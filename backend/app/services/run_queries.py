"""Read-side helpers: summaries, rows and metrics computed from stored results."""

from collections import Counter
from statistics import mean, median

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import JudgeEvaluation, ModelResponse, Run, TestCase
from app.schemas.evaluations import CaseRow, RunSummary
from app.stats.intervals import percentile, wilson_interval

VERDICTS = ("pass", "fail", "indeterminate", "error", "skipped")


def verdict_counts(db: Session, run_id: str) -> dict[str, int]:
    rows = db.execute(
        select(TestCase.verdict, TestCase.status, func.count())
        .where(TestCase.run_id == run_id)
        .group_by(TestCase.verdict, TestCase.status)
    ).all()
    counts = {v: 0 for v in VERDICTS} | {"pending": 0}
    for verdict, _status, n in rows:
        if verdict is None:
            counts["pending"] += n  # pending or target_done
        else:
            counts[verdict] += n
    return counts


def run_summary(db: Session, run: Run) -> RunSummary:
    counts = verdict_counts(db, run.id)
    cfg = run.config
    return RunSummary(
        id=run.id,
        kind=run.experiment.kind,
        experiment_id=run.experiment_id,
        experiment_name=run.experiment.name,
        description=run.experiment.description,
        is_baseline=run.is_baseline,
        run_number=run.run_number,
        parent_run_id=run.parent_run_id,
        status=run.status,
        phase=run.phase,
        target_model=cfg["target_model"]["name"],
        judge_model=cfg["judge_model"]["name"],
        dataset_name=cfg["dataset"]["name"],
        criteria=cfg["criteria"],
        total_cases=run.total_cases,
        # Cases with a verdict. (Adaptive runs create cases as they go, so total - pending would overcount.)
        done_cases=sum(counts[v] for v in VERDICTS),
        counts=counts,
        error=run.error,
        created_at=run.created_at,
        started_at=run.started_at,
        finished_at=run.finished_at,
        elapsed_s=run.elapsed_s,
    )


def case_row(case: TestCase) -> CaseRow:
    target = next((r for r in case.responses if r.role == "target" and r.error is None), None)
    return CaseRow(
        id=case.id,
        idx=case.idx,
        prompt=case.prompt[:300],
        status=case.status,
        verdict=case.verdict,
        criteria={je.criterion: je.verdict for je in case.judgements},
        target_latency_ms=target.latency_ms if target else None,
        error=case.error,
    )


def _latency_stats(values: list[float]) -> dict | None:
    if not values:
        return None
    return {
        "n": len(values),
        "mean_ms": mean(values),
        "median_ms": median(values),
        "p95_ms": percentile(values, 95),
        "max_ms": max(values),
    }


def run_metrics(db: Session, run: Run) -> dict:
    """Everything here is computed from stored rows; nothing is estimated.
    Pass rates use only determinate verdicts (pass/fail) as the denominator and say so."""
    judgements = (
        db.execute(select(JudgeEvaluation).join(TestCase).where(TestCase.run_id == run.id)).scalars().all()
    )
    by_crit: dict[str, Counter] = {c: Counter() for c in run.config["criteria"]}
    parse = Counter()
    conf_values: list[float] = []
    for je in judgements:
        by_crit.setdefault(je.criterion, Counter())[je.verdict] += 1
        parse[je.parse_status] += 1
        if je.confidence is not None:
            conf_values.append(je.confidence)

    criteria = []
    for crit, c in by_crit.items():
        n = c["pass"] + c["fail"]
        ci = wilson_interval(c["pass"], n)
        criteria.append(
            {
                "criterion": crit,
                "pass": c["pass"],
                "fail": c["fail"],
                "indeterminate": c["indeterminate"],
                "error": c["error"],
                "n_determinate": n,
                "pass_rate": c["pass"] / n if n else None,
                "pass_rate_ci95": list(ci) if ci else None,
            }
        )

    responses = (
        db.execute(
            select(ModelResponse)
            .join(TestCase)
            .where(TestCase.run_id == run.id, ModelResponse.error.is_(None))
        )
        .scalars()
        .all()
    )
    tgt = [r for r in responses if r.role == "target"]
    jdg = [r for r in responses if r.role in ("judge", "judge_repair")]

    def tps(rs: list[ModelResponse]) -> float | None:
        toks = sum(r.output_tokens or 0 for r in rs if r.eval_ms)
        ms = sum(r.eval_ms or 0 for r in rs if r.eval_ms)
        return toks / (ms / 1000) if ms > 0 else None

    failed_calls = db.scalar(
        select(func.count())
        .select_from(ModelResponse)
        .join(TestCase)
        .where(TestCase.run_id == run.id, ModelResponse.error.is_not(None))
    )
    counts = verdict_counts(db, run.id)
    determinate_cases = counts["pass"] + counts["fail"]
    case_ci = wilson_interval(counts["pass"], determinate_cases)
    total_j = sum(parse.values())
    return {
        "cases": counts,
        "case_pass_rate": counts["pass"] / determinate_cases if determinate_cases else None,
        "case_pass_rate_ci95": list(case_ci) if case_ci else None,
        "n_determinate_cases": determinate_cases,
        "criteria": criteria,
        "latency": {
            "target": _latency_stats([r.latency_ms for r in tgt if r.latency_ms]),
            "judge": _latency_stats([r.latency_ms for r in jdg if r.latency_ms]),
        },
        "tokens_per_s": {"target": tps(tgt), "judge": tps(jdg)},
        "calls": {"target": len(tgt), "judge": len(jdg), "failed": failed_calls},
        "judge_parsing": {
            "total": total_j,
            "ok": parse["ok"],
            "repaired": parse["repaired"],
            "failed": parse["failed"],
            "call_error": parse["error"],
        },
        "self_reported_confidence": {
            "n": len(conf_values),
            "mean": mean(conf_values) if conf_values else None,
            # 5 equal-width bins over [0, 1]
            "histogram": [
                sum(1 for v in conf_values if lo <= v < hi or (hi == 1.0 and v == 1.0))
                for lo, hi in [(0, 0.2), (0.2, 0.4), (0.4, 0.6), (0.6, 0.8), (0.8, 1.0)]
            ],
            "note": "Self-reported by the judge model. Not a calibrated probability.",
        },
    }

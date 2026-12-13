"""Quality gates: is a finished evaluation run good enough to ship, and did it get worse than the baseline?

Designed for CI. Every check says what it measured and why it passed or failed; nothing is estimated.
A regression only fails the gate when the drop is both bigger than the allowed tolerance AND unlikely to
be chance (exact McNemar test on the questions both runs answered). A drop that is large but not
significant is reported as a warning, because with few questions it could easily be noise.
"""

from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import Experiment, Run, TestCase, Workspace
from app.services.run_queries import run_metrics
from app.stats.agreement import mcnemar_exact

FINISHED = {"completed"}


class GateParams(BaseModel):
    """Thresholds. Defaults are deliberately loose; set your own in CI."""

    min_pass_rate: float | None = Field(None, ge=0, le=1, description="Fail below this case pass rate.")
    use_lower_bound: bool = Field(
        False, description="Compare the lower end of the 95% interval, not the point estimate (stricter)."
    )
    min_cases: int = Field(10, ge=1, le=100000, description="Fail with fewer decided cases than this.")
    max_undecided: float = Field(0.2, ge=0, le=1, description="Fail if more cases than this had no verdict.")
    max_drop: float = Field(0.05, ge=0, le=1, description="Allowed pass-rate drop against the baseline.")
    baseline_run_id: str | None = Field(None, description="Compare to this run instead of the auto baseline.")
    alpha: float = Field(0.05, gt=0, lt=1, description="Significance level for the regression test.")


def _run(db: Session, ws: Workspace, run_id: str) -> Run:
    run = db.scalar(
        select(Run)
        .join(Experiment)
        .where(
            Run.id == run_id,
            Experiment.workspace_id == ws.id,
            Experiment.kind.in_(("evaluation", "comparison")),
        )
    )
    if run is None:
        raise AppError(404, "not_found", "Evaluation run not found.")
    return run


def _fingerprint(run: Run) -> tuple:
    """What has to match for two runs to be compared fairly: the same questions, criteria and judge."""
    c = run.config
    return (
        (c.get("dataset") or {}).get("checksum_sha256"),
        tuple(sorted(c.get("criteria") or [])),
        (c.get("judge_model") or {}).get("name"),
    )


def auto_baseline(db: Session, ws: Workspace, run: Run) -> Run | None:
    """The most recent baseline run on the same dataset, criteria and judge (never the run itself)."""
    candidates = db.scalars(
        select(Run)
        .join(Experiment)
        .where(
            Experiment.workspace_id == ws.id,
            Run.is_baseline.is_(True),
            Run.status.in_(FINISHED),
            Run.id != run.id,
        )
        .order_by(Run.finished_at.desc())
    )
    fp = _fingerprint(run)
    return next((b for b in candidates if _fingerprint(b) == fp), None)


def set_baseline(db: Session, ws: Workspace, run_id: str, on: bool) -> dict:
    run = _run(db, ws, run_id)
    if on and run.status not in FINISHED:
        raise AppError(409, "not_finished", "Only a completed run can be a baseline.")
    run.is_baseline = on
    db.commit()
    return {"id": run.id, "is_baseline": run.is_baseline}


def _case_verdicts(db: Session, run: Run) -> dict[tuple, str]:
    """Overall verdict per question, keyed by the question itself so two runs line up exactly."""
    return {
        (c.prompt, c.expected or "", c.context or ""): c.verdict
        for c in db.scalars(select(TestCase).where(TestCase.run_id == run.id))
        if c.verdict in ("pass", "fail")
    }


def gate(db: Session, ws: Workspace, run_id: str, p: GateParams) -> dict:
    run = _run(db, ws, run_id)
    checks: list[dict] = []

    def add(cid: str, label: str, status: str, message: str, **data) -> None:
        checks.append({"id": cid, "label": label, "status": status, "message": message, **data})

    if run.status not in FINISHED:
        add("finished", "Run finished", "fail", f"The run is {run.status}, not completed.")
        return {"run_id": run.id, "passed": False, "checks": checks, "baseline": None}
    add("finished", "Run finished", "pass", "The run completed.")

    m = run_metrics(db, run)
    c = m["cases"]
    n_dec = m["n_determinate_cases"]
    total = run.total_cases or 1
    rate, ci = m["case_pass_rate"], m["case_pass_rate_ci95"]

    if n_dec < p.min_cases:
        add(
            "evidence",
            "Enough cases",
            "fail",
            f"Only {n_dec} decided cases; the gate needs at least {p.min_cases}.",
        )
    else:
        add("evidence", "Enough cases", "pass", f"{n_dec} decided cases (needs {p.min_cases}).")

    undecided = (c["indeterminate"] + c["error"]) / total
    add(
        "undecided",
        "Few undecided cases",
        "fail" if undecided > p.max_undecided else "pass",
        f"{undecided:.0%} of cases had no usable verdict (limit {p.max_undecided:.0%}).",
        value=undecided,
    )

    if p.min_pass_rate is not None:
        measured = (ci[0] if ci else None) if p.use_lower_bound else rate
        what = "lower end of the 95% interval" if p.use_lower_bound else "pass rate"
        if measured is None:
            add("threshold", "Pass rate threshold", "fail", "No decided cases, so there is no pass rate.")
        else:
            add(
                "threshold",
                "Pass rate threshold",
                "pass" if measured >= p.min_pass_rate else "fail",
                f"The {what} is {measured:.1%}; the threshold is {p.min_pass_rate:.1%}.",
                value=measured,
            )
    else:
        add("threshold", "Pass rate threshold", "skip", "No threshold set (min_pass_rate).")

    base = None
    if p.baseline_run_id:
        base = _run(db, ws, p.baseline_run_id)
        if _fingerprint(base) != _fingerprint(run):
            add(
                "comparable",
                "Comparable to baseline",
                "warn",
                "The baseline used a different dataset, criteria or judge, so only shared questions are compared.",
            )
    else:
        base = auto_baseline(db, ws, run)
    if base is None:
        add("regression", "No regression", "skip", "No baseline on the same dataset, criteria and judge.")
    else:
        a, b = _case_verdicts(db, base), _case_verdicts(db, run)
        shared = a.keys() & b.keys()
        lost = sum(1 for k in shared if a[k] == "pass" and b[k] == "fail")
        gained = sum(1 for k in shared if a[k] == "fail" and b[k] == "pass")
        n = len(shared)
        if n == 0:
            add(
                "regression", "No regression", "warn", "The baseline and this run share no decided questions."
            )
        else:
            before = sum(1 for k in shared if a[k] == "pass") / n
            after = sum(1 for k in shared if b[k] == "pass") / n
            drop = before - after
            pval = mcnemar_exact(lost, gained)
            significant = pval is not None and pval < p.alpha and lost > gained
            data = {"before": before, "after": after, "n": n, "lost": lost, "gained": gained, "p": pval}
            msg = (
                f"On {n} shared questions the pass rate went from {before:.1%} to {after:.1%} "
                f"({lost} newly failed, {gained} newly passed; McNemar p = {pval:.3g})."
                if pval is not None
                else f"On {n} shared questions the pass rate went from {before:.1%} to {after:.1%}."
            )
            if drop > p.max_drop and significant:
                add(
                    "regression",
                    "No regression",
                    "fail",
                    msg + f" That is a real drop beyond {p.max_drop:.0%}.",
                    **data,
                )
            elif drop > p.max_drop:
                add(
                    "regression",
                    "No regression",
                    "warn",
                    msg + " Bigger than allowed, but could be chance.",
                    **data,
                )
            else:
                add("regression", "No regression", "pass", msg, **data)

    passed = all(ch["status"] != "fail" for ch in checks)
    return {
        "run_id": run.id,
        "passed": passed,
        "checks": checks,
        "pass_rate": rate,
        "pass_rate_ci95": ci,
        "baseline": {"id": base.id, "name": base.experiment.name, "run_number": base.run_number}
        if base
        else None,
        "params": p.model_dump(),
    }

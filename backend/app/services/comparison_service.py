"""Model Comparison: the same evaluation (judge, dataset version, criteria, parameters, seed) run once per
target model, one after another. Results are compared on the SAME cases, with checks that say when a
comparison isn't fair or the evidence is too thin to call a winner."""

import itertools
import uuid

from pydantic import Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import ExecutionLog, Experiment, Run, TestCase, Workspace
from app.schemas.evaluations import Check, EvaluationConfigIn, PreflightOut
from app.services import evaluation_service as ev
from app.services import reliability_service
from app.services.run_queries import run_metrics, run_summary
from app.stats.agreement import mcnemar_exact

MIN_PAIRED = 30  # below this, "no clear difference" is the only honest call unless p is tiny


class ComparisonConfigIn(EvaluationConfigIn):
    """An evaluation config with 2-4 target models instead of one."""

    target_model: str = Field("", max_length=200)  # unused; each run gets one of target_models
    target_models: list[str] = Field(min_length=2, max_length=4)

    @field_validator("target_models")
    @classmethod
    def _distinct(cls, v: list[str]) -> list[str]:
        v = list(dict.fromkeys(m.strip() for m in v if m.strip()))
        if len(v) < 2:
            raise ValueError("Pick at least two different target models.")
        return v

    def for_model(self, model: str) -> EvaluationConfigIn:
        data = self.model_dump(exclude={"target_models"})
        data["target_model"] = model
        return EvaluationConfigIn(**data)


async def preflight(
    db: Session, ws: Workspace, ollama, cfg: ComparisonConfigIn
) -> tuple[PreflightOut, list[dict]]:
    """Runs the normal preflight for every target model, then adds comparison-specific checks."""
    checks: list[Check] = []
    snapshots: list[dict] = []
    shared_done = False
    case_count = None
    for model in cfg.target_models:
        pf, snap = await ev.preflight(db, ws, ollama, cfg.for_model(model))
        case_count = pf.case_count
        for c in pf.checks:
            if c.id in ("target", "target_think", "self_judge"):
                checks.append(c.model_copy(update={"id": f"{c.id}:{model}", "label": f"{c.label} · {model}"}))
            elif not shared_done and c.id not in ("memory", "duration"):
                checks.append(c)
        shared_done = True
        if snap:
            snapshots.append(snap)
    if cfg.judge_model in cfg.target_models:
        checks.append(
            Check(
                id="fairness_judge",
                label="Fairness",
                status="warn",
                message=f"{cfg.judge_model} is also one of the models being compared. It may favour its own answers; "
                "use a judge that isn't competing.",
            )
        )
    calls = case_count * (1 + len(cfg.criteria)) * len(cfg.target_models) if case_count else None
    if calls and calls > ev.LONG_RUN_CALLS:
        checks.append(
            Check(
                id="duration",
                label="Duration",
                status="warn",
                message=f"About {calls} model calls in total. On a CPU this can take a long time; consider fewer cases.",
            )
        )
    if case_count is not None and case_count < MIN_PAIRED:
        checks.append(
            Check(
                id="sample",
                label="Sample size",
                status="warn",
                message=f"{case_count} cases per model. Under {MIN_PAIRED}, only large differences can be told apart from chance.",
            )
        )
    if cfg.target.temperature > 0 and cfg.target.seed is None:
        checks.append(
            Check(
                id="seed",
                label="Randomness",
                status="warn",
                message="Temperature is above 0 with no seed, so each model's answers vary from run to run. "
                "Set a seed or temperature 0 for a steadier comparison.",
            )
        )
    ok = all(c.status != "fail" for c in checks) and len(snapshots) == len(cfg.target_models)
    return PreflightOut(
        ok=ok, checks=checks, case_count=case_count, model_calls=calls
    ), snapshots if ok else []


def create(db: Session, ws: Workspace, cfg: ComparisonConfigIn, snapshots: list[dict]) -> Experiment:
    exp = Experiment(
        workspace_id=ws.id, kind="comparison", name=cfg.name, description=cfg.description, tags=cfg.tags
    )
    db.add(exp)
    db.flush()
    group = str(uuid.uuid4())
    models = [s["target_model"]["name"] for s in snapshots]
    for i, snap in enumerate(snapshots):
        snap = {**snap, "comparison": {"group": group, "index": i, "models": models}}
        run = Run(
            experiment_id=exp.id,
            run_number=i + 1,
            status="queued",
            config=snap,
            config_hash=ev._hash(snap),
            dataset_version_id=snap["dataset"]["version_id"],
        )
        db.add(run)
        db.flush()
        ev._materialise(db, run, db.get(ev.DatasetVersion, snap["dataset"]["version_id"]), snap["case_count"])
        db.add(
            ExecutionLog(
                run_id=run.id,
                level="info",
                message=f"Comparison run {i + 1}/{len(snapshots)} queued for {snap['target_model']['name']}.",
            )
        )
    db.commit()
    return exp


def get_experiment(db: Session, ws: Workspace, exp_id: str) -> Experiment:
    exp = db.scalar(
        select(Experiment).where(
            Experiment.id == exp_id, Experiment.workspace_id == ws.id, Experiment.kind == "comparison"
        )
    )
    if exp is None:
        raise AppError(404, "not_found", "Comparison not found.")
    return exp


def list_comparisons(db: Session, ws: Workspace) -> list[dict]:
    exps = db.scalars(
        select(Experiment)
        .where(Experiment.workspace_id == ws.id, Experiment.kind == "comparison")
        .order_by(Experiment.created_at.desc())
    )
    out = []
    for e in exps:
        runs = sorted(e.runs, key=lambda r: r.run_number)
        statuses = [r.status for r in runs]
        out.append(
            {
                "id": e.id,
                "name": e.name,
                "created_at": e.created_at.isoformat(),
                "models": [r.config["target_model"]["name"] for r in runs],
                "judge_model": runs[0].config["judge_model"]["name"] if runs else None,
                "dataset_name": runs[0].config["dataset"]["name"] if runs else None,
                "status": _overall_status(statuses),
            }
        )
    return out


def _overall_status(statuses: list[str]) -> str:
    if any(s in ("running", "queued") for s in statuses):
        return "running" if "running" in statuses else "queued"
    if all(s == "completed" for s in statuses):
        return "completed"
    if any(s == "paused" for s in statuses):
        return "paused"
    return "incomplete"


def _case_verdicts(db: Session, run: Run) -> dict[int, str | None]:
    return {c.idx: c.verdict for c in db.scalars(select(TestCase).where(TestCase.run_id == run.id))}


def _paired(a: dict[int, str | None], b: dict[int, str | None]) -> dict:
    both_pass = a_only = b_only = both_fail = 0
    for idx in a.keys() & b.keys():
        va, vb = a[idx], b[idx]
        if va not in ("pass", "fail") or vb not in ("pass", "fail"):
            continue
        if va == vb == "pass":
            both_pass += 1
        elif va == vb == "fail":
            both_fail += 1
        elif va == "pass":
            a_only += 1
        else:
            b_only += 1
    n = both_pass + a_only + b_only + both_fail
    p = mcnemar_exact(a_only, b_only)
    if n == 0:
        verdict = "no_data"
    elif p is not None and p < 0.05:
        verdict = "a_better" if a_only > b_only else "b_better"
    else:
        verdict = "no_clear_difference"
    return {
        "n": n,
        "both_pass": both_pass,
        "both_fail": both_fail,
        "only_a_passed": a_only,
        "only_b_passed": b_only,
        "mcnemar_p": p,
        "verdict": verdict,
        "difference": (a_only - b_only) / n if n else None,
    }


def results(db: Session, ws: Workspace, user_id: str, exp_id: str) -> dict:
    exp = get_experiment(db, ws, exp_id)
    runs = sorted(exp.runs, key=lambda r: r.run_number)
    models = []
    verdicts = {}
    for r in runs:
        m = run_metrics(db, r)
        cfg = r.config["target_model"]
        models.append(
            {
                "run": run_summary(db, r).model_dump(mode="json"),
                "model": cfg["name"],
                "digest": cfg.get("digest"),
                "parameter_size": cfg.get("parameter_size"),
                "quantization": cfg.get("quantization"),
                "family": cfg.get("family"),
                "metrics": m,
            }
        )
        verdicts[r.id] = _case_verdicts(db, r)
    pairs = []
    for ra, rb in itertools.combinations(runs, 2):
        pairs.append(
            {
                "a": ra.config["target_model"]["name"],
                "b": rb.config["target_model"]["name"],
                **_paired(verdicts[ra.id], verdicts[rb.id]),
            }
        )
    return {
        "id": exp.id,
        "name": exp.name,
        "description": exp.description,
        "created_at": exp.created_at.isoformat(),
        "status": _overall_status([r.status for r in runs]),
        "judge_model": runs[0].config["judge_model"]["name"] if runs else None,
        "dataset": runs[0].config["dataset"] if runs else None,
        "criteria": runs[0].config["criteria"] if runs else [],
        "models": models,
        "pairs": pairs,
        "fairness": fairness(runs, models),
        "judge_reliability": _judge_reliability(
            db, ws, user_id, runs[0].config["judge_model"]["name"] if runs else None
        ),
    }


def fairness(runs: list[Run], models: list[dict]) -> list[dict]:
    """Checks that decide whether the comparison means what it seems to mean."""
    out: list[dict] = []

    def add(status: str, label: str, message: str) -> None:
        out.append({"status": status, "label": label, "message": message})

    if not runs:
        return out
    judge = {(r.config["judge_model"]["name"], r.config["judge_model"].get("digest")) for r in runs}
    add(
        "ok" if len(judge) == 1 else "warn",
        "Same judge",
        "Every model was graded by the same judge build."
        if len(judge) == 1
        else "The judge model changed between runs.",
    )
    data = {(r.config["dataset"]["version_id"], r.config["case_count"]) for r in runs}
    add(
        "ok" if len(data) == 1 else "warn",
        "Same cases",
        "Same dataset version and the same cases for every model."
        if len(data) == 1
        else "The models saw different cases.",
    )
    params = {repr((r.config["target"], r.config["judge"], r.config["criteria"])) for r in runs}
    add(
        "ok" if len(params) == 1 else "warn",
        "Same settings",
        "Same generation settings, criteria and judge prompts."
        if len(params) == 1
        else "Settings differ between runs.",
    )
    judge_name = runs[0].config["judge_model"]["name"]
    target_names = [m["model"] for m in models]
    if judge_name in target_names:
        add("warn", "Self-preference", f"{judge_name} judged its own answers. It may favour them.")
    else:
        fam = runs[0].config["judge_model"].get("family")
        same_fam = [m["model"] for m in models if fam and m.get("family") == fam]
        if same_fam:
            add(
                "info",
                "Same family",
                f"The judge is from the same model family as {', '.join(same_fam)}, which may share its preferences.",
            )
    sizes = {(m.get("parameter_size"), m.get("quantization")) for m in models}
    if len(sizes) > 1:
        add(
            "info",
            "Different sizes",
            "The models differ in size or quantization: "
            + "; ".join(
                f"{m['model']} {m.get('parameter_size') or '?'} {m.get('quantization') or '?'}"
                for m in models
            )
            + ". That may be the point of the comparison, but keep it in mind.",
        )
    incomplete = [m["model"] for m, r in zip(models, runs, strict=True) if r.status != "completed"]
    if incomplete:
        add(
            "warn",
            "Incomplete",
            f"Not finished for {', '.join(incomplete)}. Paired results use only cases every model finished.",
        )
    undecided = []
    for m in models:
        c = m["metrics"]["cases"]
        total = c["pass"] + c["fail"] + c["indeterminate"] + c["error"]
        if total and (c["indeterminate"] + c["error"]) / total > 0.1:
            undecided.append(f"{m['model']} ({c['indeterminate'] + c['error']}/{total})")
    if undecided:
        add(
            "warn",
            "Undecided verdicts",
            "More than 10% of cases have no usable verdict for "
            + ", ".join(undecided)
            + ". Those are left out of pass rates, which can skew the comparison.",
        )
    small = [m["model"] for m in models if m["metrics"]["n_determinate_cases"] < MIN_PAIRED]
    if small:
        add(
            "warn",
            "Small sample",
            f"Fewer than {MIN_PAIRED} decided cases for {', '.join(small)}. Treat any ranking as tentative.",
        )
    temps = {r.config["target"]["temperature"] for r in runs}
    seeds = {r.config["target"].get("seed") for r in runs}
    if any(t > 0 for t in temps) and None in seeds:
        add(
            "info",
            "Randomness",
            "Answers were sampled (temperature > 0, no seed). A rerun can give different numbers.",
        )
    return out


def _judge_reliability(db: Session, ws: Workspace, user_id: str, judge_model: str | None) -> dict | None:
    if not judge_model:
        return None
    try:
        m = reliability_service.metrics(
            db, ws.id, user_id, reliability_service.Scope(judge_model=judge_model)
        )
    except AppError:
        return None
    if m["counts"]["used"] == 0:
        return {"checked": False}
    return {
        "checked": True,
        "evidence": m["evidence"]["state"],
        "n": m["counts"]["used"],
        "false_pass_rate": m["metrics"]["false_pass_rate"],
        "false_fail_rate": m["metrics"]["false_fail_rate"],
        "agreement": m["metrics"]["agreement"],
    }

"""Preflight validation, run creation, reruns and run control."""

import hashlib
import json

import psutil
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.adapters.base import GenerationError
from app.core.errors import AppError
from app.evaluation.criteria import CRITERIA, PROMPT_TEMPLATE_VERSION
from app.models import (
    Dataset,
    DatasetVersion,
    ExecutionLog,
    Experiment,
    Run,
    TestCase,
    Workspace,
)
from app.schemas.evaluations import Check, EvaluationConfigIn, PreflightOut

LONG_RUN_CALLS = 200  # warn above this many model calls on CPU


def dataset_fields(version: DatasetVersion) -> set[str]:
    m = version.column_mapping
    return {"prompt"} | {f for f in ("expected", "context") if m.get(f)}


def _version_for(db: Session, ws: Workspace, version_id: str) -> DatasetVersion | None:
    return db.scalar(
        select(DatasetVersion)
        .join(Dataset)
        .where(DatasetVersion.id == version_id, Dataset.workspace_id == ws.id)
    )


async def preflight(
    db: Session, ws: Workspace, ollama, cfg: EvaluationConfigIn
) -> tuple[PreflightOut, dict | None]:
    """Returns the check list and, when everything mandatory passes, the frozen config snapshot."""
    checks: list[Check] = []
    snapshot: dict | None = None

    status = await ollama.status()
    if not status.reachable:
        checks.append(
            Check(id="ollama", label="Ollama", status="fail", message=status.error or "Not reachable.")
        )
    else:
        checks.append(
            Check(id="ollama", label="Ollama", status="ok", message=f"Connected (v{status.version}).")
        )
    installed = {m.name: m for m in status.models}

    model_meta: dict[str, dict] = {}
    for role, name in (("target", cfg.target_model), ("judge", cfg.judge_model)):
        label = "Target model" if role == "target" else "Judge model"
        if not status.reachable:
            checks.append(
                Check(id=role, label=label, status="fail", message="Can't check: Ollama is not reachable.")
            )
            continue
        if name not in installed:
            checks.append(
                Check(
                    id=role,
                    label=label,
                    status="fail",
                    message=f"'{name}' is not installed. Run: ollama pull {name}",
                )
            )
            continue
        try:
            info = await ollama.model_info(name)
        except GenerationError as e:
            checks.append(Check(id=role, label=label, status="fail", message=e.message))
            continue
        model_meta[role] = {
            "name": name,
            "digest": installed[name].digest,
            "size_bytes": installed[name].size_bytes,
            "family": info.family,
            "parameter_size": info.parameter_size,
            "quantization": info.quantization,
            "context_length": info.context_length,
            "supports_thinking": info.supports_thinking,
            "thinking_values": info.thinking_values,
        }
        params = cfg.target if role == "target" else cfg.judge
        if params.num_ctx and info.context_length and params.num_ctx > info.context_length:
            checks.append(
                Check(
                    id=role,
                    label=label,
                    status="fail",
                    message=f"Context length {params.num_ctx} exceeds {name}'s maximum of {info.context_length}.",
                )
            )
        else:
            checks.append(
                Check(
                    id=role,
                    label=label,
                    status="ok",
                    message=f"{name} installed ({info.parameter_size or '?'} params, {info.quantization or '?'}).",
                )
            )

    for role, label in (("target", "Target"), ("judge", "Judge")):
        meta = model_meta.get(role)
        if not meta or not meta.get("supports_thinking"):
            continue
        params = cfg.target if role == "target" else cfg.judge
        if params.think == "on" and params.max_tokens < 1024:
            checks.append(
                Check(
                    id=f"{role}_think",
                    label=f"{label} reasoning",
                    status="warn",
                    message=f"{meta['name']} will think before answering, but max output tokens is {params.max_tokens}. Thinking often uses hundreds of tokens; answers may be cut off. Consider 1024+.",
                )
            )
        else:
            mode = {
                "off": "off (answers directly)",
                "on": "on (slower, more tokens)",
                "default": "the model's default",
            }[params.think]
            checks.append(
                Check(
                    id=f"{role}_think",
                    label=f"{label} reasoning",
                    status="ok",
                    message=f"{meta['name']} is a reasoning model. Thinking is {mode}.",
                )
            )

    if cfg.target_model == cfg.judge_model and "target" in model_meta:
        checks.append(
            Check(
                id="self_judge",
                label="Judge independence",
                status="warn",
                message="The judge is the same model as the target. Judges can favour their own answers; results may be optimistic.",
            )
        )

    version = _version_for(db, ws, cfg.dataset_version_id)
    case_count = None
    if version is None:
        checks.append(Check(id="dataset", label="Dataset", status="fail", message="Dataset not found."))
    else:
        case_count = min(version.row_count, cfg.execution.max_cases or version.row_count)
        checks.append(
            Check(
                id="dataset",
                label="Dataset",
                status="ok",
                message=f"{version.dataset.name} v{version.version}: {version.row_count} rows"
                + (f", running the first {case_count}" if case_count < version.row_count else "")
                + ".",
            )
        )
        fields = dataset_fields(version)
        problems = []
        for cid in cfg.criteria:
            crit = CRITERIA.get(cid)
            if crit is None:
                problems.append(f"Unknown criterion '{cid}'.")
            elif (why := crit.missing(fields)) is not None:
                problems.append(why)
        if problems:
            checks.append(Check(id="criteria", label="Criteria", status="fail", message=" ".join(problems)))
        else:
            checks.append(
                Check(
                    id="criteria",
                    label="Criteria",
                    status="ok",
                    message=", ".join(CRITERIA[c].name for c in cfg.criteria) + ".",
                )
            )

    calls = case_count * (1 + len(cfg.criteria)) if case_count else None
    if calls:
        largest = max((m.get("size_bytes") or 0 for m in model_meta.values()), default=0)
        avail = psutil.virtual_memory().available
        if largest and largest * 1.2 > avail:
            checks.append(
                Check(
                    id="memory",
                    label="Memory",
                    status="warn",
                    message=f"The largest model needs about {largest * 1.2 / 1e9:.1f} GB but only {avail / 1e9:.1f} GB RAM is free. Close other apps or pick a smaller model.",
                )
            )
        else:
            checks.append(
                Check(
                    id="memory",
                    label="Memory",
                    status="ok",
                    message=f"{avail / 1e9:.1f} GB RAM free. Models run one at a time.",
                )
            )
        if calls > LONG_RUN_CALLS:
            checks.append(
                Check(
                    id="duration",
                    label="Duration",
                    status="warn",
                    message=f"About {calls} model calls. On a CPU this can take a long time; consider limiting the number of cases.",
                )
            )
        active = db.scalar(
            select(func.count())
            .select_from(Run)
            .join(Experiment)
            .where(Experiment.workspace_id == ws.id, Run.status.in_(("queued", "running")))
        )
        if active:
            checks.append(
                Check(
                    id="queue",
                    label="Queue",
                    status="warn",
                    message=f"{active} run(s) ahead. This run will start when they finish.",
                )
            )

    ok = all(c.status != "fail" for c in checks)
    if ok and version is not None:
        snapshot = {
            "name": cfg.name,
            "target_model": model_meta["target"],
            "judge_model": model_meta["judge"],
            "dataset": {
                "id": version.dataset_id,
                "name": version.dataset.name,
                "is_sample": version.dataset.is_sample,
                "version_id": version.id,
                "version": version.version,
                "checksum_sha256": version.checksum_sha256,
                "row_count": version.row_count,
                "mapping": version.column_mapping,
            },
            "criteria": cfg.criteria,
            "criteria_rubrics": {c: CRITERIA[c].rubric for c in cfg.criteria},
            "prompt_template_version": PROMPT_TEMPLATE_VERSION,
            "target": cfg.target.model_dump(),
            "judge": cfg.judge.model_dump(),
            "execution": cfg.execution.model_dump(),
            "case_count": case_count,
            "ollama_version": status.version,
        }
    return PreflightOut(ok=ok, checks=checks, case_count=case_count, model_calls=calls), snapshot


def _hash(cfg: dict) -> str:
    stable = {k: v for k, v in cfg.items() if k != "ollama_version"}
    return hashlib.sha256(json.dumps(stable, sort_keys=True).encode()).hexdigest()


def _materialise(db: Session, run: Run, version: DatasetVersion, limit: int) -> None:
    for item in version.items[:limit]:
        db.add(
            TestCase(
                run_id=run.id,
                dataset_item_id=item.id,
                idx=item.idx,
                prompt=item.prompt,
                expected=item.expected,
                context=item.context,
                metadata_=item.metadata_,
            )
        )
    run.total_cases = min(limit, len(version.items))


def create_run(db: Session, ws: Workspace, cfg: EvaluationConfigIn, snapshot: dict) -> Run:
    exp = Experiment(
        workspace_id=ws.id, kind="evaluation", name=cfg.name, description=cfg.description, tags=cfg.tags
    )
    db.add(exp)
    db.flush()
    run = Run(
        experiment_id=exp.id,
        run_number=1,
        status="queued",
        config=snapshot,
        config_hash=_hash(snapshot),
        dataset_version_id=snapshot["dataset"]["version_id"],
    )
    db.add(run)
    db.flush()
    _materialise(db, run, db.get(DatasetVersion, snapshot["dataset"]["version_id"]), snapshot["case_count"])
    db.add(
        ExecutionLog(
            run_id=run.id,
            level="info",
            message=f"Run queued: {run.total_cases} cases × {len(cfg.criteria)} criteria.",
        )
    )
    db.commit()
    return run


def config_in_from_run(run: Run) -> EvaluationConfigIn:
    c = run.config
    return EvaluationConfigIn(
        name=run.experiment.name,
        description=run.experiment.description,
        tags=run.experiment.tags,
        target_model=c["target_model"]["name"],
        judge_model=c["judge_model"]["name"],
        dataset_version_id=c["dataset"]["version_id"],
        criteria=c["criteria"],
        target=c["target"],
        judge=c["judge"],
        execution=c["execution"],
    )


async def rerun(db: Session, ws: Workspace, ollama, source: Run) -> tuple[PreflightOut, Run | None]:
    """New run, same experiment, same configuration. The original record is untouched."""
    if source.dataset_version_id is None:
        raise AppError(
            409,
            "dataset_deleted",
            "The dataset this run used has been deleted, so it can't be rerun exactly.",
        )
    cfg = config_in_from_run(source)
    pf, snapshot = await preflight(db, ws, ollama, cfg)
    if not pf.ok or snapshot is None:
        return pf, None
    number = (
        db.scalar(select(func.max(Run.run_number)).where(Run.experiment_id == source.experiment_id)) or 0
    ) + 1
    run = Run(
        experiment_id=source.experiment_id,
        parent_run_id=source.id,
        run_number=number,
        status="queued",
        config=snapshot,
        config_hash=_hash(snapshot),
        dataset_version_id=source.dataset_version_id,
    )
    db.add(run)
    db.flush()
    _materialise(db, run, db.get(DatasetVersion, source.dataset_version_id), snapshot["case_count"])
    notes = [f"Rerun of run #{source.run_number}."]
    for role in ("target_model", "judge_model"):
        if snapshot[role].get("digest") != source.config[role].get("digest"):
            notes.append(
                f"{snapshot[role]['name']} has a different digest than in the original run (the model was updated); results may differ."
            )
    for n in notes:
        db.add(ExecutionLog(run_id=run.id, level="warning" if "digest" in n else "info", message=n))
    db.commit()
    return pf, run


def control(db: Session, runner, run: Run, action: str) -> None:
    if run.config.get("imported"):
        raise AppError(
            409, "imported_run", "This run was imported from a garak report; there's nothing to run."
        )
    if action == "pause":
        if run.config.get("tool") == "promptfoo" and run.status == "running":
            raise AppError(
                409, "cannot_pause", "A Promptfoo run executes in one go and can't pause. Cancel it instead."
            )
        if run.status == "queued":
            run.status = "paused"
        elif run.status == "running":
            runner.request(run.id, "pause")
        else:
            raise AppError(409, "invalid_state", f"Can't pause a run that is {run.status}.")
    elif action == "cancel":
        if run.status == "running":
            runner.request(run.id, "cancel")
        elif run.status in ("queued", "paused", "interrupted", "failed"):
            for case in run.cases:
                if case.status in ("pending", "target_done"):
                    case.status, case.verdict = "skipped", "skipped"
            run.status = "cancelled"
            from app.jobs.runner import _now

            run.finished_at = _now()
            db.add(
                ExecutionLog(
                    run_id=run.id,
                    level="warning",
                    message="Run cancelled. Unfinished cases were marked skipped.",
                )
            )
        else:
            raise AppError(409, "invalid_state", f"Can't cancel a run that is {run.status}.")
    elif action == "resume":
        if run.status not in ("paused", "interrupted", "failed"):
            raise AppError(409, "invalid_state", f"Can't resume a run that is {run.status}.")
        run.status = "queued"
        run.error = None
    elif action == "retry_errors":
        if run.status in ("queued", "running"):
            raise AppError(409, "invalid_state", "Wait for the run to stop before retrying errors.")
        n = 0
        for case in run.cases:
            if case.verdict != "error":
                continue
            n += 1
            for je in list(case.judgements):
                if je.verdict == "error":
                    db.delete(je)
            case.verdict = None
            case.error = None
            case.status = "target_done" if case.target_output is not None else "pending"
        if n == 0:
            raise AppError(409, "nothing_to_retry", "This run has no errored cases.")
        run.status = "queued"
        run.error = None
        db.add(ExecutionLog(run_id=run.id, level="info", message=f"Retrying {n} errored case(s)."))
    db.commit()
    runner.wake()

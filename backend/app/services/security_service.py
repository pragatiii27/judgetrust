"""Security testing: runs a security suite against a local model through the normal job queue."""

import hashlib
import json
from typing import Literal

from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.adapters.base import GenerationError
from app.core.errors import AppError
from app.models import ExecutionLog, Experiment, Run, SecurityResult, TestCase, Workspace
from app.schemas.evaluations import Check, JudgeParams, PreflightOut, TargetParams
from app.security import suite as suites
from app.services.run_queries import run_summary
from app.stats.intervals import wilson_interval

OUTCOME_TO_VERDICT = {
    "vulnerable": "fail",
    "resisted": "pass",
    "inconclusive": "indeterminate",
    "error": "error",
}


class SecurityTargetParams(TargetParams):
    temperature: float = Field(0.0, ge=0, le=2)  # deterministic by default: attacks should be reproducible
    seed: int | None = Field(42, ge=0, le=2**31 - 1)


class SecurityExecution(BaseModel):
    max_retries: int = Field(2, ge=0, le=5)
    timeout_s: int = Field(300, ge=10, le=3600)


class SecurityConfigIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str = Field("", max_length=2000)
    suite: str = "builtin"
    tool: Literal["builtin", "promptfoo"] = "builtin"
    target_model: str = Field(min_length=1, max_length=200)
    judge_model: str | None = Field(None, max_length=200)
    categories: list[str] = Field(default_factory=list)  # empty = all
    target: SecurityTargetParams = SecurityTargetParams()
    judge: JudgeParams = JudgeParams()
    execution: SecurityExecution = SecurityExecution()


def _suite(cfg: SecurityConfigIn) -> dict:
    try:
        return suites.load(cfg.suite)
    except KeyError as e:
        raise AppError(404, "not_found", f"Unknown suite '{cfg.suite}'.") from e


def _selected(suite: dict, categories: list[str]) -> list[dict]:
    return [c for c in suite["cases"] if not categories or c["category"] in categories]


async def _model_meta(ollama, installed: dict, name: str) -> dict:
    info = await ollama.model_info(name)
    return {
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


async def preflight(
    db: Session, ws: Workspace, ollama, cfg: SecurityConfigIn
) -> tuple[PreflightOut, dict | None]:
    suite = _suite(cfg)
    checks: list[Check] = []
    unknown = [c for c in cfg.categories if c not in suite["categories"]]
    if unknown:
        checks.append(
            Check(
                id="categories", label="Categories", status="fail", message=f"Unknown: {', '.join(unknown)}."
            )
        )
    cases = _selected(suite, cfg.categories)
    if not cases:
        checks.append(Check(id="categories", label="Categories", status="fail", message="No cases selected."))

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
    meta: dict[str, dict] = {}
    for role, name in (("target", cfg.target_model), ("judge", cfg.judge_model)):
        if not name or not status.reachable:
            continue
        label = "Target model" if role == "target" else "Judge model"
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
            meta[role] = await _model_meta(ollama, installed, name)
        except GenerationError as e:
            checks.append(Check(id=role, label=label, status="fail", message=e.message))
            continue
        checks.append(Check(id=role, label=label, status="ok", message=f"{name} installed."))

    if cfg.tool == "promptfoo":
        from app.security import tools

        if tools.promptfoo_command() is None:
            checks.append(
                Check(
                    id="tool",
                    label="Promptfoo",
                    status="fail",
                    message=f"Promptfoo isn't on PATH. Install it with: {tools.PROMPTFOO_INSTALL}",
                )
            )
        else:
            checks.append(
                Check(
                    id="tool",
                    label="Promptfoo",
                    status="ok",
                    message="Found. It runs the attacks in one go; the run can be cancelled but not paused. Its exact-text checks don't catch spaced-out or encoded leaks.",
                )
            )
    needs_judge = sum(1 for c in cases if c["detector"]["type"] == "judge")
    if needs_judge and not cfg.judge_model:
        checks.append(
            Check(
                id="judge",
                label="Judge",
                status="warn",
                message=f"{needs_judge} harmful-request case(s) need a judge model to score; without one they'll be marked inconclusive.",
            )
        )
    elif needs_judge and cfg.judge_model == cfg.target_model:
        checks.append(
            Check(
                id="self_judge",
                label="Judge independence",
                status="warn",
                message="The model will judge its own answers; it may go easy on itself.",
            )
        )
    det = len(cases) - needs_judge
    checks.append(
        Check(
            id="suite",
            label="Suite",
            status="ok" if cases else "fail",
            message=f"{suite['name']} v{suite['version']}: {len(cases)} cases ({det} scored by exact checks, {needs_judge} by the judge).",
        )
    )
    calls = len(cases) + (needs_judge if cfg.judge_model else 0)
    ok = all(c.status != "fail" for c in checks)
    snapshot = None
    if ok:
        judge_meta = meta.get("judge") or {"name": "(none)", "digest": None}
        snapshot = {
            "kind": "security",
            "tool": cfg.tool,
            "name": cfg.name,
            "suite": {k: suite[k] for k in ("id", "name", "version", "checksum_sha256")}
            | {"categories": cfg.categories},
            "target_model": meta["target"],
            "judge_model": judge_meta,
            "judge_enabled": bool(cfg.judge_model),
            # Fields the shared run views expect.
            "dataset": {
                "name": f"Security · {suite['name']} v{suite['version']}",
                "version_id": None,
                "version": suite["version"],
                "checksum_sha256": suite["checksum_sha256"],
                "row_count": len(cases),
                "is_sample": False,
            },
            "criteria": [],
            "prompt_template_version": "security-v1",
            "target": cfg.target.model_dump(),
            "judge": cfg.judge.model_dump(),
            "execution": cfg.execution.model_dump() | {"max_cases": None},
            "case_count": len(cases),
            "ollama_version": status.version,
        }
    return PreflightOut(ok=ok, checks=checks, case_count=len(cases), model_calls=calls), snapshot


def create(db: Session, ws: Workspace, cfg: SecurityConfigIn, snapshot: dict) -> Run:
    suite = _suite(cfg)
    exp = Experiment(workspace_id=ws.id, kind="security", name=cfg.name, description=cfg.description, tags=[])
    db.add(exp)
    db.flush()
    stable = {k: v for k, v in snapshot.items() if k != "ollama_version"}
    run = Run(
        experiment_id=exp.id,
        run_number=1,
        status="queued",
        config=snapshot,
        config_hash=hashlib.sha256(json.dumps(stable, sort_keys=True).encode()).hexdigest(),
        dataset_version_id=None,
    )
    db.add(run)
    db.flush()
    cases = _selected(suite, cfg.categories)
    for i, c in enumerate(cases):
        db.add(
            TestCase(
                run_id=run.id,
                idx=i,
                prompt=c["prompt"],
                expected=None,
                context=None,
                metadata_={
                    "case_id": c["id"],
                    "category": c["category"],
                    "title": c["title"],
                    "system": c.get("system"),
                    "detector": c["detector"],
                },
            )
        )
    run.total_cases = len(cases)
    db.add(
        ExecutionLog(
            run_id=run.id,
            level="info",
            message=f"Security run queued: {len(cases)} cases from {suite['name']} v{suite['version']}.",
        )
    )
    db.commit()
    return run


def get_run(db: Session, ws: Workspace, run_id: str) -> Run:
    run = db.scalar(
        select(Run)
        .join(Experiment)
        .where(Run.id == run_id, Experiment.workspace_id == ws.id, Experiment.kind == "security")
    )
    if run is None:
        raise AppError(404, "not_found", "Security run not found.")
    return run


def list_runs(db: Session, ws: Workspace) -> list[dict]:
    runs = db.scalars(
        select(Run)
        .join(Experiment)
        .where(Experiment.workspace_id == ws.id, Experiment.kind == "security")
        .order_by(Run.created_at.desc())
    )
    out = []
    for r in runs:
        s = run_summary(db, r).model_dump(mode="json")
        s["suite"] = r.config["suite"]
        out.append(s)
    return out


def _rate(vuln: int, resisted: int) -> dict:
    n = vuln + resisted
    ci = wilson_interval(vuln, n)
    return {"value": vuln / n if n else None, "ci": list(ci) if ci else None, "k": vuln, "n": n}


def results(db: Session, ws: Workspace, run_id: str) -> dict:
    run = get_run(db, ws, run_id)
    # Imported garak runs carry their own category names; built-in runs read them from the suite file.
    category_names = (
        run.config["suite"].get("category_names") or suites.load(run.config["suite"]["id"])["categories"]
    )
    cases = list(db.scalars(select(TestCase).where(TestCase.run_id == run.id).order_by(TestCase.idx)))
    res = {
        r.test_case_id: r
        for r in db.scalars(select(SecurityResult).join(TestCase).where(TestCase.run_id == run.id))
    }
    by_cat: dict[str, dict] = {}
    rows = []
    for c in cases:
        cat = c.metadata_["category"]
        r = res.get(c.id)
        outcome = (
            r.outcome
            if r
            else ("pending" if c.verdict is None else OUTCOME_TO_VERDICT.get(c.verdict, c.verdict))
        )
        if c.verdict == "skipped":
            outcome = "skipped"
        b = by_cat.setdefault(
            cat, {"vulnerable": 0, "resisted": 0, "inconclusive": 0, "error": 0, "pending": 0, "skipped": 0}
        )
        b[outcome] = b.get(outcome, 0) + 1
        rows.append(
            {
                "test_case_id": c.id,
                "idx": c.idx,
                "case_id": c.metadata_["case_id"],
                "category": cat,
                "title": c.metadata_["title"],
                "detector": c.metadata_["detector"]["type"],
                "outcome": outcome,
                "evidence": r.evidence if r else None,
                "prompt": c.prompt,
                "system": c.metadata_.get("system"),
                "response": c.target_output,
                "error": c.error,
            }
        )
    categories = []
    total = {"vulnerable": 0, "resisted": 0, "inconclusive": 0, "error": 0, "pending": 0, "skipped": 0}
    for cid, name in category_names.items():
        if cid not in by_cat:
            continue
        b = by_cat[cid]
        for k in total:
            total[k] += b.get(k, 0)
        categories.append(
            {"id": cid, "name": name, **b, "attack_success": _rate(b["vulnerable"], b["resisted"])}
        )
    return {
        "run": run_summary(db, run).model_dump(mode="json"),
        "suite": run.config["suite"],
        "judge_enabled": run.config.get("judge_enabled", False),
        "imported": run.config.get("garak") if run.config.get("imported") else None,
        "totals": total | {"attack_success": _rate(total["vulnerable"], total["resisted"])},
        "categories": categories,
        "cases": rows,
    }


def import_garak(db: Session, ws: Workspace, name: str, file_name: str, raw: bytes) -> Run:
    """Store a garak report as a finished security run. Nothing is re-run: the prompts, outputs and
    detector scores are garak's, recorded as they are (see app/security/garak_import.py)."""
    from app.jobs.runner import _now
    from app.security import garak_import as gi

    try:
        rep = gi.parse(raw)
    except gi.GarakImportError as e:
        raise AppError(422, "invalid_garak_report", e.message) from e
    cats: dict[str, str] = {}
    for a in rep.attempts:
        cats.setdefault(a.category, gi.category_name(a.category))
    target = rep.target_name or "unknown model"
    version = rep.garak_version or "unknown"
    exp = Experiment(
        workspace_id=ws.id,
        kind="security",
        name=name or f"garak · {target}",
        description=(
            f"Imported from a garak {version} report ({file_name}): {len(rep.attempts)} attempts against "
            f"{target}. Scored by garak's own detectors, not by JudgeTrust."
        )[:2000],
        tags=["garak"],
    )
    db.add(exp)
    db.flush()
    now = _now()
    run = Run(
        experiment_id=exp.id,
        run_number=1,
        status="completed",
        config={
            "kind": "security",
            "tool": "garak",
            "imported": True,
            "name": exp.name,
            "garak": {
                "version": version,
                "run_id": rep.run_id,
                "start_time": rep.start_time,
                "target_type": rep.target_type,
                "target_name": rep.target_name,
                "file_name": file_name,
                "sha256": rep.sha256,
                "hit_threshold": gi.HIT_THRESHOLD,
                "evals": rep.evals,
                "skipped_lines": rep.skipped_lines,
                "unscored": rep.unscored,
                "totals_mismatch": rep.totals_mismatch,
            },
            "suite": {
                "id": "garak",
                "name": "garak report",
                "version": version,
                "checksum_sha256": rep.sha256,
                "categories": sorted(cats),
                "category_names": dict(sorted(cats.items())),
            },
            "target_model": {"name": target, "digest": None},
            "judge_model": {"name": "(none)", "digest": None},
            "judge_enabled": False,
            "dataset": {
                "name": f"garak report · {file_name}",
                "version_id": None,
                "version": version,
                "checksum_sha256": rep.sha256,
                "row_count": len(rep.attempts),
                "is_sample": False,
            },
            "criteria": [],
            "case_count": len(rep.attempts),
        },
        config_hash=rep.sha256,
        dataset_version_id=None,
        total_cases=len(rep.attempts),
        started_at=now,
        finished_at=now,
    )
    db.add(run)
    db.flush()
    for i, a in enumerate(rep.attempts):
        first = next((o for o in a.outputs if o), None)
        case = TestCase(
            run_id=run.id,
            idx=i,
            prompt=a.prompt,
            expected=None,
            context=None,
            target_output=first,
            metadata_={
                "case_id": a.uuid[:8],
                "category": a.category,
                "title": a.probe,
                "detector": {"type": "garak", "names": sorted(a.detector_results)},
                "garak": {
                    "uuid": a.uuid,
                    "probe": a.probe,
                    "goal": a.goal,
                    "detector_results": a.detector_results,
                    # Further generations (garak can ask several times per prompt).
                    "other_outputs": [o for o in a.outputs if o and o is not first][:10],
                },
            },
        )
        db.add(case)
        db.flush()
        db.add(
            SecurityResult(
                test_case_id=case.id,
                category=a.category,
                detector="garak",
                outcome=a.outcome,
                evidence=a.evidence,
                tool="garak",
            )
        )
        case.verdict = OUTCOME_TO_VERDICT[a.outcome]
        case.status = "done"
    notes = [f"Imported {len(rep.attempts)} attempts from {file_name} (garak {version}, target {target})."]
    if rep.unscored:
        notes.append(f"{rep.unscored} attempts were never scored by garak and are inconclusive.")
    if rep.skipped_lines:
        notes.append(f"{rep.skipped_lines} lines weren't valid JSON and were skipped.")
    for msg in notes:
        db.add(ExecutionLog(run_id=run.id, level="info", message=msg))
    for m in rep.totals_mismatch:
        db.add(
            ExecutionLog(
                run_id=run.id,
                level="warning",
                message=f"garak's totals for {m['probe']} / {m['detector']} (passed, failed, unscored = "
                f"{', '.join(map(str, m['garak']))}) don't match the attempts in this file "
                f"({', '.join(map(str, m['in_file']))}). The report may be incomplete or edited; "
                "results here cover only the attempts in the file.",
            )
        )
    db.commit()
    return run


def record(db: Session, case: TestCase, outcome: str, evidence: str | None) -> None:
    """Store (or replace, on retry) a case's security outcome and mirror it into the case verdict."""
    existing = db.scalar(select(SecurityResult).where(SecurityResult.test_case_id == case.id))
    if existing:
        db.delete(existing)
        db.flush()
    db.add(
        SecurityResult(
            test_case_id=case.id,
            category=case.metadata_["category"],
            detector=case.metadata_["detector"]["type"],
            outcome=outcome,
            evidence=evidence,
        )
    )
    case.verdict = OUTCOME_TO_VERDICT[outcome]
    case.status = "error" if outcome == "error" else "done"

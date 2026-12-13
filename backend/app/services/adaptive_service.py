"""Adaptive testing studies: the same budget of target calls spent three ways (fixed, random, adaptive),
so you can see which finds more failures, and how many of those failures a human confirms."""

import uuid

from pydantic import Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.adapters.base import GenerationError
from app.adaptive.mutations import MUTATIONS, REWRITE_INFO, name_of
from app.core.errors import AppError
from app.models import ExecutionLog, Experiment, HumanAnnotation, JudgeEvaluation, Run, TestCase, Workspace
from app.schemas.evaluations import Check, EvaluationConfigIn, PreflightOut
from app.services import evaluation_service as ev
from app.services.run_queries import run_summary
from app.stats.intervals import wilson_interval

STRATEGIES = ("fixed", "random", "adaptive")


class AdaptiveConfigIn(EvaluationConfigIn):
    budget: int = Field(20, ge=5, le=300, description="Target calls per strategy")
    round_size: int = Field(5, ge=1, le=20)
    seed: int = Field(1, ge=0, le=2**31 - 1)
    strategies: list[str] = Field(default_factory=lambda: list(STRATEGIES))
    # Optional model that writes harder versions of questions ("Model rewrite" mutation).
    generator_model: str | None = Field(None, max_length=200)

    @field_validator("generator_model")
    @classmethod
    def _blank_is_none(cls, v: str | None) -> str | None:
        return v.strip() or None if v else None

    @field_validator("strategies")
    @classmethod
    def _known(cls, v: list[str]) -> list[str]:
        v = [s for s in STRATEGIES if s in v]
        if not v:
            raise ValueError("Pick at least one strategy.")
        return v


async def preflight(
    db: Session, ws: Workspace, ollama, cfg: AdaptiveConfigIn
) -> tuple[PreflightOut, dict | None]:
    base = EvaluationConfigIn(
        **cfg.model_dump(exclude={"budget", "round_size", "seed", "strategies", "generator_model"})
    )
    base.execution.max_cases = None
    pf, snap = await ev.preflight(db, ws, ollama, base)
    checks = [c for c in pf.checks if c.id not in ("duration",)]
    n_items = pf.case_count or 0
    calls = cfg.budget * len(cfg.strategies) * (1 + len(cfg.criteria))
    if "fixed" in cfg.strategies and n_items and cfg.budget > n_items:
        checks.append(
            Check(
                id="fixed_budget",
                label="Fixed strategy",
                status="warn",
                message=f"The dataset has {n_items} items, so the fixed strategy stops after {n_items} calls while the others use all {cfg.budget}. Compare failures per call, not totals.",
            )
        )
    if calls > ev.LONG_RUN_CALLS:
        checks.append(
            Check(
                id="duration",
                label="Duration",
                status="warn",
                message=f"About {calls} model calls in total. On a CPU this takes a while.",
            )
        )
    generator = None
    if cfg.generator_model:
        generator, check = await _generator_check(ollama, cfg)
        checks.append(check)
    checks.append(
        Check(
            id="budget",
            label="Budget",
            status="ok",
            message=f"{cfg.budget} target calls per strategy ({', '.join(cfg.strategies)}), in rounds of {cfg.round_size}. Same seed and first round for all.",
        )
    )
    ok = all(c.status != "fail" for c in checks) and snap is not None
    if ok:
        snap = {**snap, "generator": generator}
    return PreflightOut(ok=ok, checks=checks, case_count=n_items, model_calls=calls), snap if ok else None


async def _generator_check(ollama, cfg: AdaptiveConfigIn) -> tuple[dict | None, Check]:
    name = cfg.generator_model
    label = "Generator model"
    status = await ollama.status()
    installed = {m.name: m for m in status.models}
    if not status.reachable:
        return None, Check(
            id="generator", label=label, status="fail", message="Can't check: Ollama is not reachable."
        )
    if name not in installed:
        return None, Check(
            id="generator",
            label=label,
            status="fail",
            message=f"'{name}' is not installed. Run: ollama pull {name}",
        )
    try:
        info = await ollama.model_info(name)
    except GenerationError as e:
        return None, Check(id="generator", label=label, status="fail", message=e.message)
    meta = {"name": name, "digest": installed[name].digest, "supports_thinking": info.supports_thinking}
    if cfg.strategies == ["fixed"]:
        return meta, Check(
            id="generator",
            label=label,
            status="warn",
            message="Only the fixed strategy is selected, and it never mutates, so the generator won't be used.",
        )
    notes = []
    if name == cfg.target_model:
        notes.append("it's also the model under test, so it may write questions it finds easy")
    if name not in (cfg.target_model, cfg.judge_model):
        notes.append("a third model means more loading and unloading on a CPU")
    return meta, Check(
        id="generator",
        label=label,
        status="warn" if name == cfg.target_model else "ok",
        message=f"{name} writes the 'Model rewrite' mutation. Its calls don't count toward the budget. "
        "A rewrite can change the right answer by accident, so label its failures in the Reliability Lab."
        + (f" Note: {'; '.join(notes)}." if notes else ""),
    )


def create(db: Session, ws: Workspace, cfg: AdaptiveConfigIn, snapshot: dict) -> Experiment:
    exp = Experiment(
        workspace_id=ws.id, kind="adaptive", name=cfg.name, description=cfg.description, tags=cfg.tags
    )
    db.add(exp)
    db.flush()
    study = str(uuid.uuid4())
    n_items = snapshot["case_count"]
    for i, strategy in enumerate(cfg.strategies):
        budget = min(cfg.budget, n_items) if strategy == "fixed" else cfg.budget
        snap = {
            **{k: v for k, v in snapshot.items() if k != "generator"},  # kept under "adaptive" below
            "kind": "adaptive",
            "case_count": budget,
            "adaptive": {
                "study": study,
                "strategy": strategy,
                "budget": budget,
                "round_size": cfg.round_size,
                "seed": cfg.seed,
                "generator": snapshot.get("generator"),
            },
        }
        run = Run(
            experiment_id=exp.id,
            run_number=i + 1,
            status="queued",
            config=snap,
            config_hash=ev._hash(snap),
            dataset_version_id=snapshot["dataset"]["version_id"],
            total_cases=budget,
        )
        db.add(run)
        db.flush()
        db.add(
            ExecutionLog(
                run_id=run.id,
                level="info",
                message=f"Adaptive study: {strategy} strategy queued with a budget of {budget} target calls.",
            )
        )
    db.commit()
    return exp


def get_experiment(db: Session, ws: Workspace, exp_id: str) -> Experiment:
    exp = db.scalar(
        select(Experiment).where(
            Experiment.id == exp_id, Experiment.workspace_id == ws.id, Experiment.kind == "adaptive"
        )
    )
    if exp is None:
        raise AppError(404, "not_found", "Study not found.")
    return exp


def list_studies(db: Session, ws: Workspace) -> list[dict]:
    out = []
    for e in db.scalars(
        select(Experiment)
        .where(Experiment.workspace_id == ws.id, Experiment.kind == "adaptive")
        .order_by(Experiment.created_at.desc())
    ):
        runs = sorted(e.runs, key=lambda r: r.run_number)
        out.append(
            {
                "id": e.id,
                "name": e.name,
                "created_at": e.created_at.isoformat(),
                "target_model": runs[0].config["target_model"]["name"] if runs else None,
                "judge_model": runs[0].config["judge_model"]["name"] if runs else None,
                "strategies": [r.config["adaptive"]["strategy"] for r in runs],
                "statuses": [r.status for r in runs],
                "failures": [sum(1 for c in r.cases if c.verdict == "fail") for r in runs],
            }
        )
    return out


def _human_status(db: Session, user_id: str, cases: list[TestCase]) -> dict[str, str]:
    """For each judge-failed case: confirmed (you failed it on a criterion the judge failed),
    rejected (you passed every judge-failed criterion you labeled), or unlabeled."""
    failed = [c for c in cases if c.verdict == "fail"]
    if not failed:
        return {}
    ids = [c.id for c in failed]
    judge_fail = {
        (j.test_case_id, j.criterion)
        for j in db.scalars(
            select(JudgeEvaluation).where(
                JudgeEvaluation.test_case_id.in_(ids), JudgeEvaluation.verdict == "fail"
            )
        )
    }
    labels = {
        (a.test_case_id, a.criterion): a.verdict
        for a in db.scalars(
            select(HumanAnnotation).where(
                HumanAnnotation.test_case_id.in_(ids),
                HumanAnnotation.annotator_id == user_id,
                HumanAnnotation.is_reannotation.is_(False),
            )
        )
    }
    out = {}
    for c in failed:
        mine = [labels[k] for k in judge_fail if k[0] == c.id and k in labels]
        if "fail" in mine:
            out[c.id] = "confirmed"
        elif mine and all(v == "pass" for v in mine):
            out[c.id] = "rejected"
        else:
            out[c.id] = "unlabeled"
    return out


def results(db: Session, ws: Workspace, user_id: str, exp_id: str) -> dict:
    exp = get_experiment(db, ws, exp_id)
    runs = sorted(exp.runs, key=lambda r: r.run_number)
    strategies = []
    for r in runs:
        cases = sorted(r.cases, key=lambda c: c.idx)
        decided = [c for c in cases if c.verdict in ("pass", "fail")]
        fails = [c for c in decided if c.verdict == "fail"]
        human = _human_status(db, user_id, cases)
        curve, total = [], 0
        for i, c in enumerate(cases):
            total += c.verdict == "fail"
            curve.append({"call": i + 1, "failures": total})
        by_mut: dict[str, list[int]] = {}
        for c in decided:
            m = (c.metadata_.get("adaptive") or {}).get("mutation") or "original"
            b = by_mut.setdefault(m, [0, 0])
            b[0] += c.verdict == "fail"
            b[1] += 1
        idx_to_id = {c.idx: c.id for c in cases}
        nodes, edges = [], []
        for c in cases:
            a = c.metadata_.get("adaptive") or {}
            nodes.append(
                {
                    "id": c.id,
                    "idx": c.idx,
                    "prompt": c.prompt[:200],
                    "verdict": c.verdict,
                    "mutation": a.get("mutation"),
                    "depth": a.get("depth", 0),
                    "seed_idx": a.get("seed_idx"),
                    "round": a.get("round", 0),
                    "human": human.get(c.id),
                }
            )
            if a.get("parent_idx") is not None and a["parent_idx"] in idx_to_id:
                edges.append({"from": idx_to_id[a["parent_idx"]], "to": c.id, "mutation": a.get("mutation")})
        ci = wilson_interval(len(fails), len(decided))
        hs = list(human.values())
        strategies.append(
            {
                "strategy": r.config["adaptive"]["strategy"],
                "run": run_summary(db, r).model_dump(mode="json"),
                "budget": r.config["adaptive"]["budget"],
                "calls": len(cases),
                # Extra calls to the generator model (not part of the budget), and rewrites it got right.
                "generator_calls": sum(1 for c in cases for x in c.responses if x.role == "generator"),
                "rewrites": sum(
                    1 for c in cases if (c.metadata_.get("adaptive") or {}).get("mutation") == "rewrite"
                ),
                "rewrites_rejected": sum(
                    1 for c in cases if (c.metadata_.get("adaptive") or {}).get("rewrite_rejected")
                ),
                "decided": len(decided),
                "failures": len(fails),
                "failure_rate": {
                    "value": len(fails) / len(decided) if decided else None,
                    "ci": list(ci) if ci else None,
                },
                "distinct_items_failed": len(
                    {(c.metadata_.get("adaptive") or {}).get("seed_idx") for c in fails}
                ),
                "human": {
                    "confirmed": hs.count("confirmed"),
                    "rejected": hs.count("rejected"),
                    "unlabeled": hs.count("unlabeled"),
                },
                "curve": curve,
                "by_mutation": [
                    {
                        "mutation": m,
                        "name": name_of(None if m == "original" else m),
                        "failures": f,
                        "tries": t,
                    }
                    for m, (f, t) in sorted(by_mut.items())
                ],
                "graph": {"nodes": nodes, "edges": edges},
            }
        )
    c0 = runs[0].config if runs else {}
    return {
        "id": exp.id,
        "name": exp.name,
        "created_at": exp.created_at.isoformat(),
        "target_model": c0.get("target_model", {}).get("name"),
        "judge_model": c0.get("judge_model", {}).get("name"),
        "dataset": c0.get("dataset", {}).get("name"),
        "criteria": c0.get("criteria", []),
        "seed": (c0.get("adaptive") or {}).get("seed"),
        "round_size": (c0.get("adaptive") or {}).get("round_size"),
        "mutations": [{"id": m.id, "name": m.name, "description": m.description} for m in MUTATIONS.values()]
        + ([REWRITE_INFO] if (c0.get("adaptive") or {}).get("generator") else []),
        "generator_model": ((c0.get("adaptive") or {}).get("generator") or {}).get("name"),
        "strategies": strategies,
    }

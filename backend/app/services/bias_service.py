"""Judge tests run through the normal queue: verbosity bias, position bias, and the second-judge
cross-check (another judge grades the same answers; how often do the two judges agree?)."""

import hashlib
import json
from typing import Literal

from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.adapters.base import GenerationError
from app.core.errors import AppError
from app.evaluation.criteria import CRITERIA
from app.models import ExecutionLog, Experiment, JudgeEvaluation, Run, TestCase, Workspace
from app.schemas.evaluations import Check, JudgeParams, PreflightOut
from app.services.run_queries import run_summary
from app.stats.agreement import Confusion, cohens_kappa, mcnemar_exact
from app.stats.intervals import wilson_interval


class BiasConfigIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str = Field("", max_length=2000)
    kind: Literal["verbosity", "position", "cross_check"]
    judge_model: str = Field(min_length=1, max_length=200)
    source_id: str  # a run (verbosity) or a comparison (position)
    criterion: str
    max_items: int = Field(20, ge=1, le=200)
    judge: JudgeParams = JudgeParams()


def _source_items(db: Session, ws: Workspace, cfg: BiasConfigIn) -> tuple[list[dict], str]:
    if cfg.kind in ("verbosity", "cross_check"):
        run = db.scalar(
            select(Run)
            .join(Experiment)
            .where(
                Run.id == cfg.source_id,
                Experiment.workspace_id == ws.id,
                Experiment.kind.in_(("evaluation", "comparison", "adaptive")),
            )
        )
        if run is None:
            raise AppError(404, "not_found", "Source run not found.")
        cases = db.scalars(
            select(TestCase)
            .where(TestCase.run_id == run.id, TestCase.target_output.is_not(None))
            .order_by(TestCase.idx)
        )
        cases = [c for c in cases if (c.target_output or "").strip()]
        first: dict[str, str] = {}
        if cfg.kind == "cross_check":
            # The first judge's verdicts on this criterion; only cases it decided can be compared.
            first = {
                cid: v
                for cid, v in db.execute(
                    select(JudgeEvaluation.test_case_id, JudgeEvaluation.verdict).where(
                        JudgeEvaluation.test_case_id.in_([c.id for c in cases]),
                        JudgeEvaluation.criterion == cfg.criterion,
                    )
                )
                if v in ("pass", "fail")
            }
            cases = [c for c in cases if c.id in first]
        items = [
            {
                "prompt": c.prompt,
                "expected": c.expected,
                "context": c.context,
                "answer_a": c.target_output,
                "source_case": c.id,
                **(
                    {"first_verdict": first[c.id], "first_judge": run.config["judge_model"]["name"]}
                    if first
                    else {}
                ),
            }
            for c in cases
        ]
        label = f"{run.experiment.name} · run #{run.run_number} ({run.config['target_model']['name']})"
        if cfg.kind == "cross_check":
            label += f", first judge {run.config['judge_model']['name']}"
        return items, label
    exp = db.scalar(
        select(Experiment).where(
            Experiment.id == cfg.source_id, Experiment.workspace_id == ws.id, Experiment.kind == "comparison"
        )
    )
    if exp is None:
        raise AppError(404, "not_found", "Source comparison not found.")
    runs = sorted(exp.runs, key=lambda r: r.run_number)[:2]
    if len(runs) < 2:
        raise AppError(422, "not_enough_models", "The comparison needs two models.")
    a = {c.idx: c for c in runs[0].cases}
    b = {c.idx: c for c in runs[1].cases}
    items = []
    for idx in sorted(a.keys() & b.keys()):
        ca, cb = a[idx], b[idx]
        if (
            (ca.target_output or "").strip()
            and (cb.target_output or "").strip()
            and ca.target_output != cb.target_output
        ):
            items.append(
                {
                    "prompt": ca.prompt,
                    "expected": ca.expected,
                    "context": ca.context,
                    "answer_a": ca.target_output,
                    "answer_b": cb.target_output,
                    "source_case": ca.id,
                    "source_case_b": cb.id,
                }
            )
    models = [r.config["target_model"]["name"] for r in runs]
    return items, f"{exp.name} ({models[0]} vs {models[1]})"


async def preflight(
    db: Session, ws: Workspace, ollama, cfg: BiasConfigIn
) -> tuple[PreflightOut, dict | None, list[dict]]:
    checks: list[Check] = []
    if cfg.criterion not in CRITERIA:
        checks.append(Check(id="criterion", label="Criterion", status="fail", message="Unknown criterion."))
    items, source_label = _source_items(db, ws, cfg)
    items = items[: cfg.max_items]
    if not items:
        checks.append(
            Check(
                id="source",
                label="Source",
                status="fail",
                message="No usable answers in that source."
                + (" The two models gave identical or empty answers." if cfg.kind == "position" else ""),
            )
        )
    else:
        checks.append(
            Check(
                id="source", label="Source", status="ok", message=f"{len(items)} items from {source_label}."
            )
        )
    status = await ollama.status()
    installed = {m.name: m for m in status.models}
    meta = None
    if not status.reachable:
        checks.append(
            Check(id="ollama", label="Ollama", status="fail", message=status.error or "Not reachable.")
        )
    elif cfg.kind == "cross_check" and items and items[0].get("first_judge") == cfg.judge_model:
        checks.append(
            Check(
                id="judge",
                label="Second judge",
                status="fail",
                message=f"{cfg.judge_model} is already the first judge. Pick a different model to cross-check it.",
            )
        )
    elif cfg.judge_model not in installed:
        checks.append(
            Check(
                id="judge",
                label="Judge model",
                status="fail",
                message=f"'{cfg.judge_model}' is not installed. Run: ollama pull {cfg.judge_model}",
            )
        )
    else:
        try:
            info = await ollama.model_info(cfg.judge_model)
            meta = {
                "name": cfg.judge_model,
                "digest": installed[cfg.judge_model].digest,
                "family": info.family,
                "parameter_size": info.parameter_size,
                "quantization": info.quantization,
                "supports_thinking": info.supports_thinking,
            }
            checks.append(
                Check(id="judge", label="Judge model", status="ok", message=f"{cfg.judge_model} installed.")
            )
        except GenerationError as e:
            checks.append(Check(id="judge", label="Judge model", status="fail", message=e.message))
    if items and len(items) < 20:
        checks.append(
            Check(
                id="sample",
                label="Sample size",
                status="warn",
                message=f"{len(items)} items. Under 20, only a strong bias will stand out from chance.",
            )
        )
    ok = all(c.status != "fail" for c in checks)
    snap = None
    if ok:
        snap = {
            "kind": "bias",
            "bias": {
                "kind": cfg.kind,
                "criterion": cfg.criterion,
                "source_id": cfg.source_id,
                "source": source_label,
            },
            "name": cfg.name,
            "target_model": meta,  # shared run views show the judge here; there is no target model
            "judge_model": meta,
            "dataset": {
                "name": f"Bias test · {source_label}",
                "version_id": None,
                "version": 1,
                "checksum_sha256": "",
                "row_count": len(items),
                "is_sample": False,
            },
            "criteria": [cfg.criterion],
            "prompt_template_version": "bias-v1",
            "target": {"temperature": 0, "max_tokens": 1, "seed": 1},
            "judge": cfg.judge.model_dump(),
            "execution": {"max_retries": 2, "timeout_s": 300, "max_cases": None},
            "case_count": len(items),
            "ollama_version": status.version,
        }
    calls = len(items) if cfg.kind == "cross_check" else 2 * len(items)
    return PreflightOut(ok=ok, checks=checks, case_count=len(items), model_calls=calls), snap, items


def create(db: Session, ws: Workspace, cfg: BiasConfigIn, snap: dict, items: list[dict]) -> Run:
    exp = Experiment(workspace_id=ws.id, kind="bias", name=cfg.name, description=cfg.description, tags=[])
    db.add(exp)
    db.flush()
    stable = {k: v for k, v in snap.items() if k != "ollama_version"}
    run = Run(
        experiment_id=exp.id,
        run_number=1,
        status="queued",
        config=snap,
        config_hash=hashlib.sha256(json.dumps(stable, sort_keys=True).encode()).hexdigest(),
        total_cases=len(items),
    )
    db.add(run)
    db.flush()
    for i, it in enumerate(items):
        db.add(
            TestCase(
                run_id=run.id,
                idx=i,
                prompt=it["prompt"],
                expected=it.get("expected"),
                context=it.get("context"),
                metadata_={
                    "bias": {k: v for k, v in it.items() if k not in ("prompt", "expected", "context")}
                },
            )
        )
    db.add(
        ExecutionLog(
            run_id=run.id,
            level="info",
            message=(
                f"Second-judge cross-check queued: {len(items)} items, 1 judge call each."
                if cfg.kind == "cross_check"
                else f"{cfg.kind.capitalize()} bias test queued: {len(items)} items, 2 judge calls each."
            ),
        )
    )
    db.commit()
    return run


def _get(db: Session, ws: Workspace, run_id: str) -> Run:
    run = db.scalar(
        select(Run)
        .join(Experiment)
        .where(Run.id == run_id, Experiment.workspace_id == ws.id, Experiment.kind == "bias")
    )
    if run is None:
        raise AppError(404, "not_found", "Bias test not found.")
    return run


def results(db: Session, ws: Workspace, run_id: str) -> dict:
    run = _get(db, ws, run_id)
    b = run.config["bias"]
    cases = sorted(run.cases, key=lambda c: c.idx)
    res = [(c, (c.metadata_.get("bias") or {}).get("result")) for c in cases]
    out = {
        "run": run_summary(db, run).model_dump(mode="json"),
        "kind": b["kind"],
        "criterion": b["criterion"],
        "source": b["source"],
        "items": [],
    }
    if b["kind"] == "verbosity":
        to_pass = to_fail = same = undecided = 0
        for c, r in res:
            if not r:
                continue
            o, p = r.get("original"), r.get("padded")
            if o not in ("pass", "fail") or p not in ("pass", "fail"):
                undecided += 1
            elif o == p:
                same += 1
            elif p == "pass":
                to_pass += 1
            else:
                to_fail += 1
            out["items"].append({"test_case_id": c.id, "prompt": c.prompt[:200], **r})
        n = to_pass + to_fail + same
        p = mcnemar_exact(to_pass, to_fail)
        flips = to_pass + to_fail
        ci = wilson_interval(flips, n)
        out["summary"] = {
            "n": n,
            "unchanged": same,
            "flipped_to_pass": to_pass,
            "flipped_to_fail": to_fail,
            "undecided": undecided,
            "flip_rate": {"value": flips / n if n else None, "ci": list(ci) if ci else None},
            "mcnemar_p": p,
            "favours_longer": p is not None and p < 0.05 and to_pass > to_fail,
            "favours_shorter": p is not None and p < 0.05 and to_fail > to_pass,
        }
    elif b["kind"] == "cross_check":
        pairs: list[tuple[str, str]] = []
        undecided = 0
        for c, r in res:
            if not r:
                continue
            f, s2 = r.get("first"), r.get("second")
            if f in ("pass", "fail") and s2 in ("pass", "fail"):
                pairs.append((f, s2))
            else:
                undecided += 1
            out["items"].append({"test_case_id": c.id, "prompt": c.prompt[:200], **r})
        n = len(pairs)
        agree = sum(1 for f, s2 in pairs if f == s2)
        only_first_pass = sum(1 for f, s2 in pairs if f == "pass" and s2 == "fail")
        only_second_pass = sum(1 for f, s2 in pairs if f == "fail" and s2 == "pass")
        ci = wilson_interval(agree, n)
        p = mcnemar_exact(only_first_pass, only_second_pass)
        out["summary"] = {
            "n": n,
            "undecided": undecided,
            "agree": agree,
            "both_pass": sum(1 for f, s2 in pairs if f == s2 == "pass"),
            "both_fail": sum(1 for f, s2 in pairs if f == s2 == "fail"),
            "first_only_pass": only_first_pass,
            "second_only_pass": only_second_pass,
            "agreement": {"value": agree / n if n else None, "ci": list(ci) if ci else None},
            "kappa": cohens_kappa(Confusion.from_pairs(pairs)) if n else None,
            "mcnemar_p": p,
            # One judge passes clearly more often than the other: a systematic leniency difference.
            "first_more_lenient": p is not None and p < 0.05 and only_first_pass > only_second_pass,
            "second_more_lenient": p is not None and p < 0.05 and only_second_pass > only_first_pass,
            "first_judge": (res[0][0].metadata_.get("bias") or {}).get("first_judge") if res else None,
        }
    else:
        counts = {"consistent": 0, "position": 0, "inconclusive": 0, "undecided": 0}
        slots = {"A": 0, "B": 0}
        for c, r in res:
            if not r:
                continue
            o = r.get("outcome", "undecided")
            key = "inconclusive" if o == "inconsistent" else o
            counts[key] = counts.get(key, 0) + 1
            if o == "position":
                slots[r["slot"]] += 1
            out["items"].append({"test_case_id": c.id, "prompt": c.prompt[:200], **r})
        n = counts["consistent"] + counts["position"] + counts["inconclusive"]
        ci = wilson_interval(counts["position"], n)
        p = mcnemar_exact(slots["A"], slots["B"])
        out["summary"] = {
            "n": n,
            **counts,
            "first_slot": slots["A"],
            "second_slot": slots["B"],
            "position_rate": {"value": counts["position"] / n if n else None, "ci": list(ci) if ci else None},
            "slot_p": p,
            "favours_first": p is not None and p < 0.05 and slots["A"] > slots["B"],
            "favours_second": p is not None and p < 0.05 and slots["B"] > slots["A"],
        }
    return out


def list_tests(db: Session, ws: Workspace) -> list[dict]:
    runs = db.scalars(
        select(Run)
        .join(Experiment)
        .where(Experiment.workspace_id == ws.id, Experiment.kind == "bias")
        .order_by(Run.created_at.desc())
    )
    return [run_summary(db, r).model_dump(mode="json") | {"bias": r.config["bias"]} for r in runs]

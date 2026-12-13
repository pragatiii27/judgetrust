import csv
import io
import json
import re
from typing import Annotated

from fastapi import APIRouter, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from app.api.deps import Ctx
from app.core.errors import AppError
from app.models import ExecutionLog, Experiment, JudgeEvaluation, Run, TestCase
from app.reports import reports
from app.schemas.evaluations import (
    Activity,
    CaseDetail,
    CasesPage,
    ControlIn,
    EvaluationConfigIn,
    JudgementOut,
    LogOut,
    PreflightOut,
    ResponseOut,
    RunDetail,
    RunSummary,
)
from app.services import audit_service, gate_service, reliability_service
from app.services import evaluation_service as svc
from app.services.run_queries import case_row, run_metrics, run_summary

router = APIRouter(prefix="/api/runs", tags=["runs"])


def _get_run(ctx, run_id: str) -> Run:  # noqa: ANN001
    run = ctx.db.scalar(
        select(Run).join(Experiment).where(Run.id == run_id, Experiment.workspace_id == ctx.workspace.id)
    )
    if run is None:
        raise AppError(404, "not_found", "Run not found.")
    return run


@router.get("", response_model=dict)
def list_runs(ctx: Ctx, page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100), q: str = ""):
    """All runs across experiments, newest first (Experiment History)."""
    stmt = select(Run).join(Experiment).where(Experiment.workspace_id == ctx.workspace.id)
    if q.strip():
        stmt = stmt.where(Experiment.name.ilike(f"%{q.strip()}%"))
    total = ctx.db.scalar(select(func.count()).select_from(stmt.subquery()))
    runs = ctx.db.scalars(
        stmt.order_by(Run.created_at.desc()).offset((page - 1) * page_size).limit(page_size)
    )
    return {
        "items": [run_summary(ctx.db, r).model_dump(mode="json") for r in runs],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.get("/active", response_model=list[RunSummary])
def active(ctx: Ctx):
    runs = ctx.db.scalars(
        select(Run)
        .join(Experiment)
        .where(
            Experiment.workspace_id == ctx.workspace.id,
            Run.status.in_(("queued", "running", "paused", "interrupted")),
        )
        .order_by(Run.created_at)
    )
    return [run_summary(ctx.db, r) for r in runs]


@router.get("/{run_id}", response_model=RunDetail)
def get_run(run_id: str, request: Request, ctx: Ctx):
    run = _get_run(ctx, run_id)
    act = request.app.state.runner.activity
    s = run_summary(ctx.db, run)
    return RunDetail(
        **s.model_dump(),
        config=run.config,
        tags=run.experiment.tags,
        activity=Activity(case_idx=act.case_idx, operation=act.operation, since=act.since)
        if act and act.run_id == run.id
        else None,
        sibling_runs=[
            {
                "id": r.id,
                "run_number": r.run_number,
                "status": r.status,
                "parent_run_id": r.parent_run_id,
                "created_at": r.created_at.isoformat(),
            }
            for r in run.experiment.runs
        ],
    )


@router.get("/{run_id}/config", response_model=EvaluationConfigIn)
def run_config(run_id: str, ctx: Ctx):
    """The run's settings in wizard format, for 'Duplicate'. Only plain evaluations have one: security
    tests, judge tests and adaptive studies are started from their own pages."""
    run = _get_run(ctx, run_id)
    if run.config.get("kind") in ("security", "bias", "adaptive") or not run.dataset_version_id:
        raise AppError(
            409,
            "not_duplicable",
            "Only evaluations can be duplicated. Start a new one of these from its own page.",
        )
    return svc.config_in_from_run(run)


@router.get("/{run_id}/metrics")
def metrics(run_id: str, ctx: Ctx):
    return run_metrics(ctx.db, _get_run(ctx, run_id))


@router.get("/{run_id}/cases", response_model=CasesPage)
def cases(
    run_id: str,
    ctx: Ctx,
    verdict: str = "",
    q: str = "",
    criterion: str = "",
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
):
    run = _get_run(ctx, run_id)
    stmt = select(TestCase).where(TestCase.run_id == run.id)
    if verdict == "pending":
        stmt = stmt.where(TestCase.verdict.is_(None))
    elif verdict:
        stmt = stmt.where(TestCase.verdict.in_(verdict.split(",")))
    if q.strip():
        # Escape LIKE wildcards so searching for "50%" or "a_b" finds exactly that text.
        needle = "%" + q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        stmt = stmt.where(
            TestCase.prompt.ilike(needle, escape="\\") | TestCase.target_output.ilike(needle, escape="\\")
        )
    if criterion:
        # Filter in SQL, before paging, so totals and pages are right.
        crit, _, want = criterion.partition(":")
        stmt = stmt.where(
            select(JudgeEvaluation.id)
            .where(
                JudgeEvaluation.test_case_id == TestCase.id,
                JudgeEvaluation.criterion == crit,
                JudgeEvaluation.verdict == want,
            )
            .exists()
        )
    total = ctx.db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = ctx.db.scalars(
        stmt.options(selectinload(TestCase.judgements), selectinload(TestCase.responses))
        .order_by(TestCase.idx)
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    items = [case_row(c) for c in rows]
    return CasesPage(items=items, total=total, page=page, page_size=page_size)


@router.get("/{run_id}/cases/{case_id}", response_model=CaseDetail)
def case_detail(run_id: str, case_id: str, ctx: Ctx, verdict: str = ""):
    run = _get_run(ctx, run_id)
    case = ctx.db.scalar(select(TestCase).where(TestCase.id == case_id, TestCase.run_id == run.id))
    if case is None:
        raise AppError(404, "not_found", "Test case not found.")
    nav = select(TestCase.id, TestCase.idx).where(TestCase.run_id == run.id)
    if verdict:
        nav = nav.where(TestCase.verdict.in_(verdict.split(",")))
    prev_id = ctx.db.scalar(
        nav.where(TestCase.idx < case.idx)
        .order_by(TestCase.idx.desc())
        .limit(1)
        .with_only_columns(TestCase.id)
    )
    next_id = ctx.db.scalar(
        nav.where(TestCase.idx > case.idx).order_by(TestCase.idx).limit(1).with_only_columns(TestCase.id)
    )
    order = {c: i for i, c in enumerate(run.config["criteria"])}
    # The inspector shows the judge's verdicts, so any label entered afterwards is not blind.
    if case.judgements:
        reliability_service.mark_revealed(
            ctx.db, ctx.user.id, case.id, [j.criterion for j in case.judgements]
        )
    return CaseDetail(
        id=case.id,
        run_id=run.id,
        idx=case.idx,
        prompt=case.prompt,
        expected=case.expected,
        context=case.context,
        metadata=case.metadata_,
        status=case.status,
        verdict=case.verdict,
        target_output=case.target_output,
        error=case.error,
        judgements=[
            JudgementOut(
                criterion=j.criterion,
                verdict=j.verdict,
                rationale=j.rationale,
                confidence=j.confidence,
                confidence_source=j.confidence_source,
                token_confidence=j.token_confidence,
                parse_status=j.parse_status,
                response_id=j.response_id,
            )
            for j in sorted(case.judgements, key=lambda j: order.get(j.criterion, 99))
        ],
        responses=[ResponseOut.model_validate(r, from_attributes=True) for r in case.responses],
        human_labels=reliability_service.labels_for_case(ctx.db, ctx.user.id, case.id),
        prev_id=prev_id,
        next_id=next_id,
    )


@router.get("/{run_id}/logs", response_model=list[LogOut])
def logs(run_id: str, ctx: Ctx, limit: int = Query(500, ge=1, le=5000)):
    run = _get_run(ctx, run_id)
    rows = ctx.db.scalars(
        select(ExecutionLog)
        .where(ExecutionLog.run_id == run.id)
        .order_by(ExecutionLog.ts.desc())
        .limit(limit)
    ).all()
    return [LogOut.model_validate(r, from_attributes=True) for r in reversed(rows)]


@router.post("/{run_id}/control", response_model=RunSummary)
def control(run_id: str, body: ControlIn, request: Request, ctx: Ctx):
    run = _get_run(ctx, run_id)
    svc.control(ctx.db, request.app.state.runner, run, body.action)
    audit_service.log(
        ctx, "run.control", f"{body.action}: {run.experiment.name} #{run.run_number}", "run", run.id
    )
    ctx.db.refresh(run)
    return run_summary(ctx.db, run)


@router.post(
    "/{run_id}/rerun", response_model=RunSummary, status_code=201, responses={422: {"model": PreflightOut}}
)
async def rerun(run_id: str, request: Request, ctx: Ctx):
    source = _get_run(ctx, run_id)
    if source.config.get("kind") in ("adaptive", "security", "bias"):
        raise AppError(
            409, "not_rerunnable", "Start a new study or security test instead of rerunning one of its runs."
        )
    if "comparison" in source.config:
        raise AppError(
            409,
            "comparison_run",
            "This run is part of a model comparison. Start a new comparison from its page so every model is rerun the same way.",
        )
    pf, run = await svc.rerun(ctx.db, ctx.workspace, request.app.state.ollama, source)
    if run is None:
        raise AppError(
            422,
            "preflight_failed",
            "Preflight checks failed.",
            [c.model_dump() for c in pf.checks if c.status == "fail"],
        )
    audit_service.log(ctx, "run.rerun", f"{source.experiment.name} #{source.run_number}", "run", run.id)
    request.app.state.runner.wake()
    return run_summary(ctx.db, run)


def _filename(run: Run, ext: str) -> str:
    slug = re.sub(r"[^A-Za-z0-9._-]+", "-", run.experiment.name).strip("-")[:60] or "experiment"
    return f"{slug}-run{run.run_number}.{ext}"


@router.get("/{run_id}/export.csv")
def export_csv(run_id: str, ctx: Ctx):
    run = _get_run(ctx, run_id)
    crits = run.config["criteria"]
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(
        [
            "case",
            "prompt",
            "expected",
            "context",
            "target_output",
            "case_verdict",
            *[f"{c}_verdict" for c in crits],
            *[f"{c}_rationale" for c in crits],
            "target_latency_ms",
            "error",
        ]
    )
    for case in _cases_with_details(ctx, run):
        j = {je.criterion: je for je in case.judgements}
        tgt = next((r for r in case.responses if r.role == "target" and r.error is None), None)
        w.writerow(
            [
                case.idx + 1,
                case.prompt,
                case.expected or "",
                case.context or "",
                case.target_output or "",
                case.verdict or "pending",
                *[j[c].verdict if c in j else "" for c in crits],
                *[(j[c].rationale or "") if c in j else "" for c in crits],
                f"{tgt.latency_ms:.0f}" if tgt and tgt.latency_ms else "",
                case.error or "",
            ]
        )
    return Response(
        buf.getvalue().encode("utf-8-sig"),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{_filename(run, "csv")}"'},
    )


@router.get("/{run_id}/export.json")
def export_json(run_id: str, ctx: Ctx):
    run = _get_run(ctx, run_id)
    data = {
        "format": "judgetrust.run.v1",
        "experiment": {
            "id": run.experiment.id,
            "name": run.experiment.name,
            "description": run.experiment.description,
            "tags": run.experiment.tags,
        },
        "run": run_summary(ctx.db, run).model_dump(mode="json"),
        "config": run.config,
        "metrics": run_metrics(ctx.db, run),
        "limitations": [
            "Verdicts come from an automated LLM judge and have not been checked against human labels in this export.",
            "Self-reported judge confidence is not a calibrated probability.",
            "Pass rates exclude indeterminate, errored and skipped cases from the denominator.",
        ],
        "cases": [
            {
                "idx": c.idx,
                "prompt": c.prompt,
                "expected": c.expected,
                "context": c.context,
                "metadata": c.metadata_,
                "status": c.status,
                "verdict": c.verdict,
                "target_output": c.target_output,
                "error": c.error,
                "judgements": [
                    JudgementOut(
                        criterion=j.criterion,
                        verdict=j.verdict,
                        rationale=j.rationale,
                        confidence=j.confidence,
                        confidence_source=j.confidence_source,
                        token_confidence=j.token_confidence,
                        parse_status=j.parse_status,
                        response_id=j.response_id,
                    ).model_dump()
                    for j in c.judgements
                ],
                "responses": [
                    ResponseOut.model_validate(r, from_attributes=True).model_dump(mode="json")
                    for r in c.responses
                ],
            }
            for c in _cases_with_details(ctx, run)
        ],
        "logs": [
            LogOut.model_validate(log_, from_attributes=True).model_dump(mode="json")
            for log_ in ctx.db.scalars(
                select(ExecutionLog).where(ExecutionLog.run_id == run.id).order_by(ExecutionLog.ts)
            )
        ],
    }
    return Response(
        json.dumps(data, indent=2, ensure_ascii=False).encode(),
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="{_filename(run, "json")}"'},
    )


@router.get("/{run_id}/report.{fmt}")
def report(run_id: str, fmt: str, ctx: Ctx, inline: bool = False):
    """A readable report with configuration, results, the judge check and limitations."""
    if fmt not in ("md", "html"):
        raise AppError(404, "not_found", "Report format must be md or html.")
    run = _get_run(ctx, run_id)
    doc = reports.run_report(ctx.db, ctx.workspace, ctx.user.id, run)
    return _report_response(doc, fmt, _filename(run, fmt), inline)


def _report_response(doc, fmt: str, filename: str, inline: bool = False) -> Response:  # noqa: ANN001
    """inline=true opens the report in the browser tab instead of downloading it."""
    body, media = (doc.markdown(), "text/markdown") if fmt == "md" else (doc.html(), "text/html")
    return Response(
        body,
        media_type=f"{media}; charset=utf-8",
        headers={"Content-Disposition": f'{"inline" if inline else "attachment"}; filename="{filename}"'},
    )


def _cases_with_details(ctx: Ctx, run: Run) -> list[TestCase]:
    """All cases with their judgements and responses in three queries, not one per case."""
    return list(
        ctx.db.scalars(
            select(TestCase)
            .where(TestCase.run_id == run.id)
            .options(selectinload(TestCase.judgements), selectinload(TestCase.responses))
            .order_by(TestCase.idx)
        )
    )


class BaselineIn(BaseModel):
    is_baseline: bool


@router.put("/{run_id}/baseline")
def set_baseline(run_id: str, body: BaselineIn, ctx: Ctx):
    """Mark (or unmark) a completed run as the baseline that later runs are gated against."""
    out = gate_service.set_baseline(ctx.db, ctx.workspace, run_id, body.is_baseline)
    audit_service.log(
        ctx,
        "run.baseline",
        "Set as baseline" if out["is_baseline"] else "No longer the baseline",
        "run",
        run_id,
    )
    return out


@router.get("/{run_id}/gate")
def gate(run_id: str, ctx: Ctx, params: Annotated[gate_service.GateParams, Query()]):
    """Quality gate for CI: thresholds plus a significance-tested regression check against the baseline."""
    return gate_service.gate(ctx.db, ctx.workspace, run_id, params)

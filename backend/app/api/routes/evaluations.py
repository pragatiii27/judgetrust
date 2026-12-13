from fastapi import APIRouter, Query, Request
from sqlalchemy import func, or_, select

from app.api.deps import Ctx
from app.core.errors import AppError
from app.evaluation.criteria import CRITERIA
from app.models import Experiment, Run
from app.schemas.evaluations import (
    CriterionOut,
    EvaluationConfigIn,
    ExperimentRow,
    ExperimentsPage,
    PreflightOut,
    RunSummary,
)
from app.services import audit_service
from app.services import evaluation_service as svc
from app.services.run_queries import run_summary

router = APIRouter(prefix="/api/evaluations", tags=["evaluations"])


@router.get("/criteria", response_model=list[CriterionOut])
def criteria(_ctx: Ctx):
    return [
        CriterionOut(
            id=c.id,
            name=c.name,
            description=c.description,
            requires_all=list(c.requires_all),
            requires_any=list(c.requires_any),
        )
        for c in CRITERIA.values()
    ]


@router.post("/preflight", response_model=PreflightOut)
async def preflight(body: EvaluationConfigIn, request: Request, ctx: Ctx):
    pf, _ = await svc.preflight(ctx.db, ctx.workspace, request.app.state.ollama, body)
    return pf


@router.post("", response_model=RunSummary, status_code=201)
async def create(body: EvaluationConfigIn, request: Request, ctx: Ctx):
    """Re-runs every preflight check server-side; the client can't skip them."""
    pf, snapshot = await svc.preflight(ctx.db, ctx.workspace, request.app.state.ollama, body)
    if not pf.ok or snapshot is None:
        raise AppError(
            422,
            "preflight_failed",
            "Preflight checks failed.",
            [c.model_dump() for c in pf.checks if c.status == "fail"],
        )
    run = svc.create_run(ctx.db, ctx.workspace, body, snapshot)
    audit_service.log(ctx, "evaluation.create", body.name, "run", run.id)
    request.app.state.runner.wake()
    return run_summary(ctx.db, run)


@router.get("", response_model=ExperimentsPage)
def list_experiments(
    ctx: Ctx,
    q: str = "",
    status: str = "",
    sort: str = Query("created_desc", pattern="^(created_desc|created_asc|name_asc|name_desc)$"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
):
    latest = (
        select(Run.experiment_id, func.max(Run.run_number).label("n")).group_by(Run.experiment_id).subquery()
    )
    stmt = (
        select(Experiment, Run)
        .join(latest, latest.c.experiment_id == Experiment.id)
        .join(Run, (Run.experiment_id == Experiment.id) & (Run.run_number == latest.c.n))
        .where(Experiment.workspace_id == ctx.workspace.id, Experiment.kind == "evaluation")
    )
    if q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Experiment.name.ilike(like),
                Experiment.description.ilike(like),
                Run.config["target_model"]["name"].as_string().ilike(like),
                Run.config["judge_model"]["name"].as_string().ilike(like),
                Run.config["dataset"]["name"].as_string().ilike(like),
            )
        )
    if status:
        stmt = stmt.where(Run.status.in_(status.split(",")))
    order = {
        "created_desc": Experiment.created_at.desc(),
        "created_asc": Experiment.created_at.asc(),
        "name_asc": func.lower(Experiment.name).asc(),
        "name_desc": func.lower(Experiment.name).desc(),
    }[sort]
    total = ctx.db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = ctx.db.execute(stmt.order_by(order).offset((page - 1) * page_size).limit(page_size)).all()
    items = []
    for exp, run in rows:
        items.append(
            ExperimentRow(
                id=exp.id,
                name=exp.name,
                description=exp.description,
                tags=exp.tags,
                created_at=exp.created_at,
                run_count=len(exp.runs),
                latest_run=run_summary(ctx.db, run),
            )
        )
    return ExperimentsPage(items=items, total=total, page=page, page_size=page_size)


@router.delete("/{experiment_id}", status_code=204)
def delete(experiment_id: str, ctx: Ctx):
    exp = ctx.db.scalar(
        select(Experiment).where(Experiment.id == experiment_id, Experiment.workspace_id == ctx.workspace.id)
    )
    if exp is None:
        raise AppError(404, "not_found", "Experiment not found.")
    if any(r.status in ("queued", "running") for r in exp.runs):
        raise AppError(
            409, "experiment_active", "This experiment has a queued or running run. Cancel it first."
        )
    name, kind = exp.name, exp.kind
    ctx.db.delete(exp)
    ctx.db.commit()
    audit_service.log(ctx, "experiment.delete", f"{name} ({kind})", "experiment", experiment_id)

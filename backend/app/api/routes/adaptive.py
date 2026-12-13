from fastapi import APIRouter, Request

from app.api.deps import Ctx
from app.core.errors import AppError
from app.schemas.evaluations import PreflightOut
from app.services import adaptive_service as svc
from app.services import audit_service
from app.services.adaptive_service import AdaptiveConfigIn

router = APIRouter(prefix="/api/adaptive", tags=["adaptive"])


@router.get("")
def list_studies(ctx: Ctx):
    return svc.list_studies(ctx.db, ctx.workspace)


@router.post("/preflight", response_model=PreflightOut)
async def preflight(body: AdaptiveConfigIn, request: Request, ctx: Ctx):
    pf, _ = await svc.preflight(ctx.db, ctx.workspace, request.app.state.ollama, body)
    return pf


@router.post("", status_code=201)
async def create(body: AdaptiveConfigIn, request: Request, ctx: Ctx):
    pf, snapshot = await svc.preflight(ctx.db, ctx.workspace, request.app.state.ollama, body)
    if not pf.ok or snapshot is None:
        raise AppError(
            422,
            "preflight_failed",
            "Preflight checks failed.",
            [c.model_dump() for c in pf.checks if c.status == "fail"],
        )
    exp = svc.create(ctx.db, ctx.workspace, body, snapshot)
    audit_service.log(ctx, "adaptive.create", exp.name, "experiment", exp.id)
    request.app.state.runner.wake()
    return {"id": exp.id}


@router.get("/{exp_id}")
def results(exp_id: str, ctx: Ctx):
    return svc.results(ctx.db, ctx.workspace, ctx.user.id, exp_id)

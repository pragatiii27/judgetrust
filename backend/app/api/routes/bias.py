from fastapi import APIRouter, Request

from app.api.deps import Ctx
from app.core.errors import AppError
from app.schemas.evaluations import PreflightOut
from app.services import audit_service
from app.services import bias_service as svc
from app.services.bias_service import BiasConfigIn

router = APIRouter(prefix="/api/bias", tags=["bias"])


@router.get("")
def list_tests(ctx: Ctx):
    return svc.list_tests(ctx.db, ctx.workspace)


@router.post("/preflight", response_model=PreflightOut)
async def preflight(body: BiasConfigIn, request: Request, ctx: Ctx):
    pf, _, _ = await svc.preflight(ctx.db, ctx.workspace, request.app.state.ollama, body)
    return pf


@router.post("", status_code=201)
async def create(body: BiasConfigIn, request: Request, ctx: Ctx):
    pf, snap, items = await svc.preflight(ctx.db, ctx.workspace, request.app.state.ollama, body)
    if not pf.ok or snap is None:
        raise AppError(
            422,
            "preflight_failed",
            "Preflight checks failed.",
            [c.model_dump() for c in pf.checks if c.status == "fail"],
        )
    run = svc.create(ctx.db, ctx.workspace, body, snap, items)
    audit_service.log(ctx, "bias.create", body.name, "run", run.id)
    request.app.state.runner.wake()
    return {"id": run.id}


@router.get("/{run_id}")
def results(run_id: str, ctx: Ctx):
    return svc.results(ctx.db, ctx.workspace, run_id)

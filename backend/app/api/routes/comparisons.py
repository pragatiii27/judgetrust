import re

from fastapi import APIRouter, Request

from app.api.deps import Ctx
from app.api.routes.runs import _report_response
from app.core.errors import AppError
from app.reports import reports
from app.schemas.evaluations import PreflightOut
from app.services import audit_service
from app.services import comparison_service as svc
from app.services.comparison_service import ComparisonConfigIn

router = APIRouter(prefix="/api/comparisons", tags=["comparisons"])


@router.get("")
def list_comparisons(ctx: Ctx):
    return svc.list_comparisons(ctx.db, ctx.workspace)


@router.post("/preflight", response_model=PreflightOut)
async def preflight(body: ComparisonConfigIn, request: Request, ctx: Ctx):
    pf, _ = await svc.preflight(ctx.db, ctx.workspace, request.app.state.ollama, body)
    return pf


@router.post("", status_code=201)
async def create(body: ComparisonConfigIn, request: Request, ctx: Ctx):
    """Preflight runs again server-side for every model; the client can't skip it."""
    pf, snapshots = await svc.preflight(ctx.db, ctx.workspace, request.app.state.ollama, body)
    if not pf.ok:
        raise AppError(
            422,
            "preflight_failed",
            "Preflight checks failed.",
            [c.model_dump() for c in pf.checks if c.status == "fail"],
        )
    exp = svc.create(ctx.db, ctx.workspace, body, snapshots)
    audit_service.log(ctx, "comparison.create", exp.name, "experiment", exp.id)
    request.app.state.runner.wake()
    return {"id": exp.id}


@router.get("/{exp_id}")
def results(exp_id: str, ctx: Ctx):
    return svc.results(ctx.db, ctx.workspace, ctx.user.id, exp_id)


@router.get("/{exp_id}/config")
def config(exp_id: str, ctx: Ctx):
    """The comparison's settings, to start a new comparison from them."""
    exp = svc.get_experiment(ctx.db, ctx.workspace, exp_id)
    runs = sorted(exp.runs, key=lambda r: r.run_number)
    c = runs[0].config
    return {
        "name": exp.name,
        "description": exp.description,
        "tags": exp.tags,
        "target_models": [r.config["target_model"]["name"] for r in runs],
        "judge_model": c["judge_model"]["name"],
        "dataset_version_id": c["dataset"]["version_id"],
        "criteria": c["criteria"],
        "target": c["target"],
        "judge": c["judge"],
        "execution": c["execution"],
    }


@router.get("/{exp_id}/report.{fmt}")
def report(exp_id: str, fmt: str, ctx: Ctx, inline: bool = False):
    if fmt not in ("md", "html"):
        raise AppError(404, "not_found", "Report format must be md or html.")
    exp = svc.get_experiment(ctx.db, ctx.workspace, exp_id)
    doc = reports.comparison_report(ctx.db, ctx.workspace, ctx.user.id, exp_id)
    slug = re.sub(r"[^A-Za-z0-9._-]+", "-", exp.name).strip("-")[:60] or "comparison"
    return _report_response(doc, fmt, f"{slug}-comparison.{fmt}", inline)

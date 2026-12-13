import re

from fastapi import APIRouter, File, Form, Query, Request, UploadFile
from fastapi.responses import Response

from app.api.deps import Ctx
from app.api.routes.runs import _report_response
from app.core.errors import AppError
from app.reports import reports
from app.schemas.evaluations import PreflightOut
from app.security import suite as suites
from app.security import tools
from app.services import audit_service
from app.services import security_service as svc
from app.services.run_queries import run_summary
from app.services.security_service import SecurityConfigIn

router = APIRouter(prefix="/api/security", tags=["security"])


@router.get("/suites")
def list_suites(ctx: Ctx):
    return [suites.summary(suites.load("builtin"))]


@router.get("/suites/{suite_id}/cases")
def suite_cases(suite_id: str, ctx: Ctx):
    try:
        s = suites.load(suite_id)
    except KeyError as e:
        raise AppError(404, "not_found", "Suite not found.") from e
    return [
        {
            "id": c["id"],
            "category": c["category"],
            "title": c["title"],
            "detector": c["detector"]["type"],
            "system": c.get("system"),
            "prompt": c["prompt"],
        }
        for c in s["cases"]
    ]


@router.get("/tools")
def tool_status(ctx: Ctx):
    return tools.status()


@router.get("/suites/{suite_id}/promptfoo.yaml")
def promptfoo_export(
    suite_id: str,
    ctx: Ctx,
    target_model: str = Query(min_length=1, max_length=200),
    judge_model: str = "",
    categories: str = "",
):
    """The suite as a Promptfoo config you can run yourself: npx promptfoo eval -c <file>."""
    if not re.fullmatch(r"[\w.:/-]+", target_model) or (
        judge_model and not re.fullmatch(r"[\w.:/-]+", judge_model)
    ):
        raise AppError(422, "invalid_model", "That doesn't look like an Ollama model name.")
    try:
        s = suites.load(suite_id)
    except KeyError as e:
        raise AppError(404, "not_found", "Suite not found.") from e
    cats = [c for c in categories.split(",") if c]
    body = tools.promptfoo_yaml(s, target_model, judge_model or None, cats or None)
    return Response(
        body,
        media_type="application/yaml; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="judgetrust-{suite_id}-promptfoo.yaml"'},
    )


@router.post("/preflight", response_model=PreflightOut)
async def preflight(body: SecurityConfigIn, request: Request, ctx: Ctx):
    pf, _ = await svc.preflight(ctx.db, ctx.workspace, request.app.state.ollama, body)
    return pf


@router.post("/runs", status_code=201)
async def create(body: SecurityConfigIn, request: Request, ctx: Ctx):
    pf, snapshot = await svc.preflight(ctx.db, ctx.workspace, request.app.state.ollama, body)
    if not pf.ok or snapshot is None:
        raise AppError(
            422,
            "preflight_failed",
            "Preflight checks failed.",
            [c.model_dump() for c in pf.checks if c.status == "fail"],
        )
    run = svc.create(ctx.db, ctx.workspace, body, snapshot)
    audit_service.log(ctx, "security.create", body.name, "run", run.id)
    request.app.state.runner.wake()
    return run_summary(ctx.db, run).model_dump(mode="json")


@router.post("/import/garak", status_code=201)
async def import_garak(ctx: Ctx, file: UploadFile = File(...), name: str = Form("", max_length=200)):
    """Import a garak report (garak.<id>.report.jsonl) as a finished security run."""
    from app.security.garak_import import MAX_BYTES

    raw = await file.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise AppError(413, "file_too_large", f"The report is larger than {MAX_BYTES // (1024 * 1024)} MB.")
    file_name = (file.filename or "report.jsonl").replace("\\", "/").rsplit("/", 1)[-1][:200]
    run = svc.import_garak(ctx.db, ctx.workspace, name.strip(), file_name, raw)
    audit_service.log(ctx, "security.import", file_name, "run", run.id)
    return run_summary(ctx.db, run).model_dump(mode="json")


@router.get("/runs")
def list_runs(ctx: Ctx):
    return svc.list_runs(ctx.db, ctx.workspace)


@router.get("/runs/{run_id}")
def results(run_id: str, ctx: Ctx):
    return svc.results(ctx.db, ctx.workspace, run_id)


@router.get("/runs/{run_id}/report.{fmt}")
def report(run_id: str, fmt: str, ctx: Ctx, inline: bool = False):
    if fmt not in ("md", "html"):
        raise AppError(404, "not_found", "Report format must be md or html.")
    run = svc.get_run(ctx.db, ctx.workspace, run_id)
    doc = reports.security_report(ctx.db, ctx.workspace, run_id)
    slug = re.sub(r"[^A-Za-z0-9._-]+", "-", run.experiment.name).strip("-")[:60] or "security"
    return _report_response(doc, fmt, f"{slug}-security.{fmt}", inline)

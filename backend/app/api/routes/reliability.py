from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.api.deps import Ctx
from app.services import audit_service
from app.services import reliability_service as svc
from app.services.reliability_service import Scope

router = APIRouter(prefix="/api/reliability", tags=["reliability"])


def _scope(judge_model: str, criterion: str, run_id: str) -> Scope:
    return Scope(judge_model=judge_model or None, criterion=criterion or None, run_id=run_id or None)


class AnnotationIn(BaseModel):
    test_case_id: str
    criterion: str = Field(min_length=1, max_length=50)
    verdict: Literal["pass", "fail", "uncertain"]
    notes: str = Field(default="", max_length=4000)
    # How the queue chose this item: "random" labels feed the metrics, "targeted" ones are reported apart.
    selection: Literal["random", "targeted"] = "random"


class AnnotationUpdate(BaseModel):
    verdict: Literal["pass", "fail", "uncertain"]
    notes: str = Field(default="", max_length=4000)


class RevealIn(BaseModel):
    test_case_id: str
    criterion: str


class RecheckIn(BaseModel):
    n: int = Field(ge=1, le=200)
    judge_model: str = ""
    criterion: str = ""
    run_id: str = ""


@router.get("/scopes")
def scopes(ctx: Ctx):
    return svc.scopes(ctx.db, ctx.workspace.id, ctx.user.id)


@router.get("/queue")
def queue(
    ctx: Ctx,
    judge_model: str = "",
    criterion: str = "",
    run_id: str = "",
    mode: Literal["label", "recheck"] = "label",
    strategy: Literal["random", "targeted", "overlap"] = "random",
):
    return svc.queue(
        ctx.db, ctx.workspace.id, ctx.user.id, _scope(judge_model, criterion, run_id), mode, strategy
    )


@router.post("/reveal")
def reveal(body: RevealIn, ctx: Ctx):
    return svc.reveal(ctx.db, ctx.workspace.id, ctx.user.id, body.test_case_id, body.criterion)


@router.post("/annotations", status_code=201)
def submit(body: AnnotationIn, ctx: Ctx):
    out = svc.submit(
        ctx.db,
        ctx.workspace.id,
        ctx.user.id,
        body.test_case_id,
        body.criterion,
        body.verdict,
        body.notes,
        body.selection,
    )
    audit_service.log(
        ctx, "label.create", f"{body.criterion}: {body.verdict}", "test_case", body.test_case_id
    )
    return out


@router.patch("/annotations/{ann_id}")
def update(ann_id: str, body: AnnotationUpdate, ctx: Ctx):
    out = svc.update(ctx.db, ctx.workspace.id, ctx.user.id, ann_id, body.verdict, body.notes)
    audit_service.log(ctx, "label.update", f"{out['criterion']}: {out['verdict']}", "annotation", ann_id)
    return out


@router.delete("/annotations/{ann_id}", status_code=204)
def delete(ann_id: str, ctx: Ctx):
    svc.delete(ctx.db, ctx.workspace.id, ctx.user.id, ann_id)
    audit_service.log(ctx, "label.delete", "", "annotation", ann_id)


@router.post("/recheck")
def recheck(body: RecheckIn, ctx: Ctx):
    return svc.create_rechecks(
        ctx.db, ctx.workspace.id, ctx.user.id, _scope(body.judge_model, body.criterion, body.run_id), body.n
    )


@router.get("/team")
def team(ctx: Ctx, judge_model: str = "", criterion: str = "", run_id: str = ""):
    """Human-vs-human agreement on items two or more people labelled, next to the judge's."""
    return svc.team_agreement(ctx.db, ctx.workspace.id, _scope(judge_model, criterion, run_id))


@router.get("/metrics")
def metrics(
    ctx: Ctx,
    judge_model: str = "",
    criterion: str = "",
    run_id: str = "",
    include_unblinded: bool = False,
    confidence: Literal["none", "self_reported", "token_probability"] = "none",
):
    return svc.metrics(
        ctx.db,
        ctx.workspace.id,
        ctx.user.id,
        _scope(judge_model, criterion, run_id),
        include_unblinded=include_unblinded,
        confidence_source=confidence,
    )


@router.get("/disagreements")
def disagreements(
    ctx: Ctx,
    judge_model: str = "",
    criterion: str = "",
    run_id: str = "",
    kind: Literal["all", "false_pass", "false_fail"] = "all",
    include_unblinded: bool = False,
):
    return svc.disagreements(
        ctx.db, ctx.workspace.id, ctx.user.id, _scope(judge_model, criterion, run_id), kind, include_unblinded
    )


@router.get("/consistency")
def consistency(ctx: Ctx, judge_model: str = "", criterion: str = "", run_id: str = ""):
    return svc.consistency(ctx.db, ctx.workspace.id, ctx.user.id, _scope(judge_model, criterion, run_id))

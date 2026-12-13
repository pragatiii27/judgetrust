from datetime import datetime

from fastapi import APIRouter, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field

from app.api.deps import Ctx, CurrentUser, DbDep
from app.services import audit_service, team_service

router = APIRouter(prefix="/api", tags=["team"])


class MemberIn(BaseModel):
    email: str = Field(min_length=3, max_length=320)


@router.get("/team")
def get_team(ctx: Ctx):
    return {**team_service.team(ctx.db, ctx.workspace, ctx.user, ctx.role)}


@router.get("/team/memberships")
def my_memberships(user: CurrentUser, db: DbDep):
    return team_service.memberships(db, user)


@router.post("/team/members", status_code=201)
def add_member(body: MemberIn, ctx: Ctx):
    ctx.require_owner()
    m, user = team_service.add(ctx.db, ctx.workspace, body.email)
    audit_service.log(ctx, "member.add", f"Added {user.email} as a labeller", "user", user.id)
    return team_service.team(ctx.db, ctx.workspace, ctx.user, ctx.role)


@router.delete("/team/members/{member_id}", status_code=204)
def remove_member(member_id: str, ctx: Ctx):
    ctx.require_owner()
    user = team_service.remove(ctx.db, ctx.workspace, member_id)
    audit_service.log(ctx, "member.remove", f"Removed {user.email}", "user", user.id)


@router.post("/team/leave/{workspace_id}", status_code=204)
def leave(workspace_id: str, user: CurrentUser, db: DbDep):
    ws = team_service.leave(db, user, workspace_id)
    audit_service.record(db, ws.id, user, "member.leave", f"{user.email} left")


@router.get("/audit")
def audit(
    ctx: Ctx,
    action: str | None = Query(None, max_length=200),
    before: datetime | None = None,
    limit: int = Query(100, ge=1, le=500),
):
    ctx.require_owner()
    rows = audit_service.events(ctx.db, ctx.workspace.id, action, before, limit)
    return {
        "items": [audit_service.event_out(e) for e in rows],
        "has_more": len(rows) == limit,
        "actions": audit_service.ACTIONS,
    }


@router.get("/audit.csv")
def audit_csv(ctx: Ctx):
    ctx.require_owner()
    rows = audit_service.events(ctx.db, ctx.workspace.id, limit=100_000)
    return Response(
        audit_service.to_csv(rows),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="judgetrust-activity.csv"'},
    )

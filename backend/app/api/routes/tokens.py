"""Personal API tokens. Managing tokens needs a real login session: a token can't mint more tokens."""

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from app.api.deps import Ctx, SettingsDep
from app.core.errors import AppError
from app.services import audit_service
from app.services import token_service as svc

router = APIRouter(prefix="/api/tokens", tags=["tokens"])


class TokenIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    # None = never expires.
    expires_in_days: int | None = Field(default=90, ge=1, le=3650)


def _session_only(request: Request, settings: SettingsDep) -> None:
    if not request.cookies.get(settings.session_cookie_name):
        raise AppError(403, "session_required", "Manage API tokens from the app, while logged in.")


@router.get("")
def list_tokens(ctx: Ctx):
    return svc.list_tokens(ctx.db, ctx.user)


@router.post("", status_code=201)
def create(body: TokenIn, ctx: Ctx, request: Request, settings: SettingsDep):
    _session_only(request, settings)
    out = svc.create(ctx.db, ctx.user, body.name, body.expires_in_days)
    audit_service.log(ctx, "token.create", f"{body.name} ({out['prefix']}…)", "token", out["id"])
    return out


@router.delete("/{token_id}", status_code=204)
def revoke(token_id: str, ctx: Ctx, request: Request, settings: SettingsDep):
    _session_only(request, settings)
    svc.revoke(ctx.db, ctx.user, token_id)
    audit_service.log(ctx, "token.revoke", "", "token", token_id)

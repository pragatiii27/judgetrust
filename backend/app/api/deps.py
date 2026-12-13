from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.db import get_db
from app.core.errors import AppError
from app.models import User, Workspace, WorkspaceMember
from app.services import auth_service, token_service

DbDep = Annotated[Session, Depends(get_db)]
SettingsDep = Annotated[Settings, Depends(get_settings)]


def get_current_user(request: Request, db: DbDep, settings: SettingsDep) -> User:
    # Scripts and CI send a personal API token: "Authorization: Bearer jt_…".
    auth = request.headers.get("authorization", "")
    if auth[:7].lower() == "bearer ":
        user = token_service.user_for_api_token(db, auth[7:].strip())
        if user is None:
            raise AppError(401, "invalid_token", "That API token is invalid, expired or revoked.")
        request.state.via = "token"
        return user
    token = request.cookies.get(settings.session_cookie_name)
    if not token:
        raise AppError(401, "not_authenticated", "Please log in.")
    user = auth_service.user_for_token(db, token)
    if user is None:
        raise AppError(401, "session_expired", "Your session has expired. Please log in again.")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


WORKSPACE_HEADER = "x-judgetrust-workspace"
UNSAFE = {"POST", "PUT", "PATCH", "DELETE"}
# What a labeller may change in someone else's workspace: their own labels, and nothing else.
LABELLER_WRITES = ("/api/reliability/reveal", "/api/reliability/annotations", "/api/reliability/recheck")


@dataclass
class Context:
    user: User
    workspace: Workspace
    db: Session
    role: str = "owner"  # owner | labeller
    via: str = "web"  # web | token

    @property
    def is_owner(self) -> bool:
        return self.role == "owner"

    def require_owner(self) -> None:
        if not self.is_owner:
            raise AppError(403, "owner_only", "Only the workspace owner can do this.")


def resolve_workspace(db: Session, user: User, wanted: str | None) -> tuple[Workspace, str]:
    """The user's own workspace, or one they were added to as a labeller (by its id)."""
    own = auth_service.workspace_for(db, user)
    if not wanted or wanted == own.id:
        return own, "owner"
    m = db.get(Workspace, wanted)
    member = (
        db.query(WorkspaceMember).filter_by(workspace_id=wanted, user_id=user.id).one_or_none() if m else None
    )
    if member is None:
        raise AppError(404, "workspace_not_found", "That workspace doesn't exist or you're not a member.")
    return m, member.role


def get_context(request: Request, user: CurrentUser, db: DbDep) -> Context:
    # The header for API calls; ?ws= for plain links (downloads, reports opened in a new tab).
    wanted = request.headers.get(WORKSPACE_HEADER) or request.query_params.get("ws")
    ws, role = resolve_workspace(db, user, wanted)
    if role != "owner" and request.method in UNSAFE and not request.url.path.startswith(LABELLER_WRITES):
        raise AppError(
            403,
            "labeller_read_only",
            "You're a labeller here: you can label items, but not change anything else.",
        )
    return Context(user=user, workspace=ws, db=db, role=role, via=getattr(request.state, "via", "web"))


Ctx = Annotated[Context, Depends(get_context)]

"""Labellers: other local accounts added to a workspace so several people can label the same items."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import User, Workspace, WorkspaceMember

MAX_MEMBERS = 20


def _user_out(u: User) -> dict:
    return {"id": u.id, "email": u.email, "display_name": u.display_name}


def team(db: Session, workspace: Workspace, me: User, role: str) -> dict:
    owner = db.get(User, workspace.owner_id)
    members = db.execute(
        select(WorkspaceMember, User)
        .join(User, User.id == WorkspaceMember.user_id)
        .where(WorkspaceMember.workspace_id == workspace.id)
        .order_by(WorkspaceMember.created_at)
    ).all()
    return {
        "workspace": {"id": workspace.id, "name": workspace.name},
        "role": role,
        "owner": _user_out(owner),
        "members": [
            {**_user_out(u), "member_id": m.id, "role": m.role, "added_at": m.created_at.isoformat()}
            for m, u in members
        ],
    }


def memberships(db: Session, me: User) -> list[dict]:
    """Workspaces this user was added to (for the workspace switcher)."""
    rows = db.execute(
        select(WorkspaceMember, Workspace, User)
        .join(Workspace, Workspace.id == WorkspaceMember.workspace_id)
        .join(User, User.id == Workspace.owner_id)
        .where(WorkspaceMember.user_id == me.id)
        .order_by(Workspace.name)
    ).all()
    return [
        {"workspace_id": w.id, "name": w.name, "owner": owner.display_name, "role": m.role}
        for m, w, owner in rows
    ]


def add(db: Session, workspace: Workspace, email: str) -> tuple[WorkspaceMember, User]:
    user = db.scalar(select(User).where(User.email == email.strip().lower()))
    if user is None:
        raise AppError(
            404,
            "user_not_found",
            "No account with that email on this JudgeTrust. Ask them to sign up here first.",
        )
    if user.id == workspace.owner_id:
        raise AppError(422, "is_owner", "That's you: you already own this workspace.")
    n = db.query(WorkspaceMember).filter_by(workspace_id=workspace.id).count()
    if n >= MAX_MEMBERS:
        raise AppError(422, "too_many_members", f"A workspace can have at most {MAX_MEMBERS} labellers.")
    if db.query(WorkspaceMember).filter_by(workspace_id=workspace.id, user_id=user.id).one_or_none():
        raise AppError(409, "already_member", f"{user.email} is already a labeller here.")
    m = WorkspaceMember(workspace_id=workspace.id, user_id=user.id, role="labeller")
    db.add(m)
    db.commit()
    return m, user


def remove(db: Session, workspace: Workspace, member_id: str) -> User:
    m = db.scalar(
        select(WorkspaceMember).where(
            WorkspaceMember.id == member_id, WorkspaceMember.workspace_id == workspace.id
        )
    )
    if m is None:
        raise AppError(404, "member_not_found", "That labeller isn't in this workspace.")
    user = db.get(User, m.user_id)
    db.delete(m)
    db.commit()
    return user


def leave(db: Session, me: User, workspace_id: str) -> Workspace:
    m = db.scalar(
        select(WorkspaceMember).where(
            WorkspaceMember.workspace_id == workspace_id, WorkspaceMember.user_id == me.id
        )
    )
    if m is None:
        raise AppError(404, "not_a_member", "You're not a labeller in that workspace.")
    ws = db.get(Workspace, workspace_id)
    db.delete(m)
    db.commit()
    return ws

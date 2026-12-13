"""The audit log: an append-only record of who did what in a workspace, and when."""

import csv
import io
from datetime import datetime

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.models import AuditEvent, User

# Shown in the app as plain words.
ACTIONS = {
    "auth.login": "Logged in",
    "auth.signup": "Account created",
    "evaluation.create": "Started an evaluation",
    "comparison.create": "Started a comparison",
    "security.create": "Started a security test",
    "security.import": "Imported a garak report",
    "adaptive.create": "Started an adaptive study",
    "bias.create": "Started a judge test",
    "experiment.delete": "Deleted",
    "run.control": "Changed a run",
    "run.rerun": "Re-ran",
    "run.baseline": "Changed the baseline",
    "dataset.create": "Added a dataset",
    "dataset.edit": "Edited a dataset",
    "dataset.delete": "Deleted a dataset",
    "dataset.samples": "Added the sample datasets",
    "demo.seed": "Added example data",
    "label.create": "Labelled an item",
    "label.update": "Changed a label",
    "label.delete": "Deleted a label",
    "token.create": "Created an API token",
    "token.revoke": "Revoked an API token",
    "member.add": "Added a labeller",
    "member.remove": "Removed a labeller",
    "member.leave": "Left the workspace",
}


def record(
    db: Session,
    workspace_id: str,
    user: User | None,
    action: str,
    summary: str = "",
    target_type: str = "",
    target_id: str = "",
    via: str = "web",
    commit: bool = True,
) -> None:
    db.add(
        AuditEvent(
            workspace_id=workspace_id,
            user_id=user.id if user else None,
            user_email=user.email if user else "",
            action=action,
            target_type=target_type,
            target_id=target_id or "",
            summary=summary[:500],
            via=via,
        )
    )
    if commit:
        db.commit()


def log(ctx, action: str, summary: str = "", target_type: str = "", target_id: str = "") -> None:  # noqa: ANN001
    """Record from a request context."""
    record(ctx.db, ctx.workspace.id, ctx.user, action, summary, target_type, target_id, via=ctx.via)


def event_out(e: AuditEvent) -> dict:
    return {
        "id": e.id,
        "at": e.created_at.isoformat(),
        "user_email": e.user_email,
        "action": e.action,
        "action_label": ACTIONS.get(e.action, e.action),
        "target_type": e.target_type,
        "target_id": e.target_id,
        "summary": e.summary,
        "via": e.via,
    }


def events(
    db: Session,
    workspace_id: str,
    action: str | None = None,
    before: datetime | None = None,
    limit: int = 100,
) -> list[AuditEvent]:
    q = select(AuditEvent).where(AuditEvent.workspace_id == workspace_id)
    if action:  # one or more comma-separated prefixes, e.g. "dataset" or "run,experiment"
        prefixes = [p.strip() for p in action.split(",") if p.strip()]
        q = q.where(or_(*(AuditEvent.action.startswith(p) for p in prefixes)))
    if before:
        q = q.where(AuditEvent.created_at < before)
    return list(db.scalars(q.order_by(AuditEvent.created_at.desc(), AuditEvent.id.desc()).limit(limit)))


def to_csv(rows: list[AuditEvent]) -> str:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["time (UTC)", "who", "action", "what", "target type", "target id", "via"])
    for e in rows:
        summary = e.summary
        if summary[:1] in "=+-@":  # keep spreadsheet apps from treating text as a formula
            summary = "'" + summary
        w.writerow(
            [
                e.created_at.isoformat(),
                e.user_email,
                ACTIONS.get(e.action, e.action),
                summary,
                e.target_type,
                e.target_id,
                e.via,
            ]
        )
    return buf.getvalue()

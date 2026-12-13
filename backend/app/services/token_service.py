"""Personal API tokens: create (shown once), list, revoke, and resolve a Bearer token to its user."""

import secrets
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.security import hash_token
from app.models import ApiToken, User

PREFIX = "jt_"
MAX_TOKENS = 20


def _aware(dt: datetime | None) -> datetime | None:
    return dt if dt is None or dt.tzinfo else dt.replace(tzinfo=UTC)


def token_out(t: ApiToken) -> dict:
    return {
        "id": t.id,
        "name": t.name,
        "prefix": t.prefix,
        "created_at": _aware(t.created_at).isoformat(),
        "expires_at": _aware(t.expires_at).isoformat() if t.expires_at else None,
        "last_used_at": _aware(t.last_used_at).isoformat() if t.last_used_at else None,
    }


def create(db: Session, user: User, name: str, days: int | None) -> dict:
    active = db.scalars(
        select(ApiToken).where(ApiToken.user_id == user.id, ApiToken.revoked_at.is_(None))
    ).all()
    if len(active) >= MAX_TOKENS:
        raise AppError(409, "too_many_tokens", f"You have {MAX_TOKENS} tokens. Revoke one you no longer use.")
    raw = PREFIX + secrets.token_urlsafe(32)
    t = ApiToken(
        user_id=user.id,
        name=name.strip(),
        token_hash=hash_token(raw),
        prefix=raw[:10],
        expires_at=datetime.now(UTC) + timedelta(days=days) if days else None,
    )
    db.add(t)
    db.commit()
    # The only time the token itself leaves the server.
    return token_out(t) | {"token": raw}


def list_tokens(db: Session, user: User) -> list[dict]:
    rows = db.scalars(
        select(ApiToken)
        .where(ApiToken.user_id == user.id, ApiToken.revoked_at.is_(None))
        .order_by(ApiToken.created_at.desc())
    )
    return [token_out(t) for t in rows]


def revoke(db: Session, user: User, token_id: str) -> None:
    t = db.scalar(select(ApiToken).where(ApiToken.id == token_id, ApiToken.user_id == user.id))
    if t is None or t.revoked_at is not None:
        raise AppError(404, "not_found", "Token not found.")
    t.revoked_at = datetime.now(UTC)
    db.commit()


def user_for_api_token(db: Session, raw: str) -> User | None:
    if not raw.startswith(PREFIX):
        return None
    t = db.scalar(select(ApiToken).where(ApiToken.token_hash == hash_token(raw)))
    if t is None or t.revoked_at is not None:
        return None
    now = datetime.now(UTC)
    if t.expires_at is not None and _aware(t.expires_at) <= now:
        return None
    # Record use at most once a minute, so busy scripts don't write on every request.
    if t.last_used_at is None or (now - _aware(t.last_used_at)) > timedelta(minutes=1):
        t.last_used_at = now
        db.commit()
    return t.user_id and db.get(User, t.user_id)

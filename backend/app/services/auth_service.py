import threading
import time
from collections import defaultdict, deque
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import AppError
from app.core.security import (
    hash_password,
    hash_token,
    needs_rehash,
    new_session_token,
    verify_password,
)
from app.models import ApiToken, User, UserSession, Workspace


class LoginThrottle:
    """In-memory failed-login counter per email. Enough for a local single-machine app."""

    def __init__(self, max_failures: int, window_s: int):
        self.max_failures = max_failures
        self.window_s = window_s
        self._failures: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def _prune(self, key: str, now: float) -> deque[float]:
        q = self._failures[key]
        while q and now - q[0] > self.window_s:
            q.popleft()
        return q

    def check(self, key: str) -> None:
        with self._lock:
            q = self._prune(key, time.monotonic())
            if len(q) >= self.max_failures:
                retry = int(self.window_s - (time.monotonic() - q[0])) + 1
                raise AppError(
                    429, "too_many_attempts", f"Too many failed attempts. Try again in {retry} seconds."
                )

    def fail(self, key: str) -> None:
        with self._lock:
            self._prune(key, time.monotonic()).append(time.monotonic())

    def reset(self, key: str) -> None:
        with self._lock:
            self._failures.pop(key, None)


def normalize_email(email: str) -> str:
    return email.strip().lower()


def signup_allowed(db: Session, mode: str) -> bool:
    if mode == "open":
        return True
    if mode == "first_only":
        return db.scalar(select(func.count()).select_from(User)) == 0
    return False


def signup(db: Session, email: str, display_name: str, password: str, mode: str = "open") -> User:
    if not signup_allowed(db, mode):
        raise AppError(
            403,
            "signup_closed",
            "Sign-up is turned off on this server. Ask the admin to create an account for you.",
        )
    email = normalize_email(email)
    if db.scalar(select(User).where(User.email == email)):
        raise AppError(409, "email_taken", "An account with this email already exists.")
    user = User(email=email, display_name=display_name, password_hash=hash_password(password))
    db.add(user)
    db.flush()
    db.add(Workspace(owner_id=user.id, name=f"{display_name}'s workspace"))
    db.commit()
    return user


def authenticate(db: Session, throttle: LoginThrottle, email: str, password: str) -> User:
    email = normalize_email(email)
    throttle.check(email)
    user = db.scalar(select(User).where(User.email == email))
    # Same message for unknown email and wrong password, so accounts can't be probed.
    if user is None or not verify_password(user.password_hash, password):
        throttle.fail(email)
        raise AppError(401, "invalid_credentials", "Incorrect email or password.")
    throttle.reset(email)
    if needs_rehash(user.password_hash):
        user.password_hash = hash_password(password)
        db.commit()
    return user


def create_session(db: Session, user: User, settings: Settings) -> str:
    token = new_session_token()
    db.add(
        UserSession(
            user_id=user.id,
            token_hash=hash_token(token),
            expires_at=datetime.now(UTC) + timedelta(days=settings.session_days),
        )
    )
    db.commit()
    return token


def _aware(dt: datetime) -> datetime:
    # SQLite drops tzinfo; all stored times are UTC.
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


def user_for_token(db: Session, token: str) -> User | None:
    sess = db.scalar(select(UserSession).where(UserSession.token_hash == hash_token(token)))
    if sess is None or sess.revoked_at is not None or _aware(sess.expires_at) <= datetime.now(UTC):
        return None
    return sess.user


def revoke_session(db: Session, token: str) -> None:
    sess = db.scalar(select(UserSession).where(UserSession.token_hash == hash_token(token)))
    if sess and sess.revoked_at is None:
        sess.revoked_at = datetime.now(UTC)
        db.commit()


def reset_password(db: Session, email: str, new_password: str) -> None:
    """Used by the local CLI. Also revokes every existing session for the user."""
    user = db.scalar(select(User).where(User.email == normalize_email(email)))
    if user is None:
        raise AppError(404, "user_not_found", "No account with that email.")
    user.password_hash = hash_password(new_password)
    for s in user.sessions:
        if s.revoked_at is None:
            s.revoked_at = datetime.now(UTC)
    # API tokens act as the user too, so a password reset stops them as well.
    for t in db.scalars(select(ApiToken).where(ApiToken.user_id == user.id, ApiToken.revoked_at.is_(None))):
        t.revoked_at = datetime.now(UTC)
    db.commit()


def workspace_for(db: Session, user: User) -> Workspace:
    ws = db.scalar(select(Workspace).where(Workspace.owner_id == user.id).order_by(Workspace.created_at))
    if ws is None:  # defensive: every signup creates one
        ws = Workspace(owner_id=user.id, name=f"{user.display_name}'s workspace")
        db.add(ws)
        db.commit()
    return ws

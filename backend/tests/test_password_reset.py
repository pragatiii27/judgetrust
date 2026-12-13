from app.core.security import verify_password
from app.models import User
from app.services import auth_service
from tests.conftest import USER


def test_reset_password_changes_hash_and_revokes_sessions(logged_in, session_factory):
    with session_factory() as db:
        auth_service.reset_password(db, USER["email"], "brand-new-pass-2")
        user = db.query(User).one()
        assert verify_password(user.password_hash, "brand-new-pass-2")
        assert not verify_password(user.password_hash, USER["password"])
        assert all(s.revoked_at is not None for s in user.sessions)

    assert logged_in.get("/api/auth/me").status_code == 401
    logged_in.cookies.clear()
    r = logged_in.post("/api/auth/login", json={"email": USER["email"], "password": "brand-new-pass-2"})
    assert r.status_code == 200

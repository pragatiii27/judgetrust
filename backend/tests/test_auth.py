from sqlalchemy import select

from app.models import User, UserSession
from tests.conftest import USER


def test_signup_creates_user_workspace_and_session(client, session_factory):
    r = client.post("/api/auth/signup", json=USER)
    assert r.status_code == 201
    body = r.json()
    assert body["email"] == "ada@example.com"  # normalized
    assert body["workspace"]["name"] == "Ada's workspace"
    assert "password" not in r.text and "hash" not in r.text
    assert "jt_session" in r.cookies

    with session_factory() as db:
        user = db.scalar(select(User))
        assert user.password_hash.startswith("$argon2id$")
        assert USER["password"] not in user.password_hash
        sess = db.scalar(select(UserSession))
        assert sess.token_hash != r.cookies["jt_session"]  # only the hash is stored


def test_signup_duplicate_email_is_rejected(client):
    client.post("/api/auth/signup", json=USER)
    r = client.post("/api/auth/signup", json={**USER, "email": "ada@example.com"})
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "email_taken"


def test_signup_validation(client):
    r = client.post("/api/auth/signup", json={"email": "nope", "display_name": " ", "password": "short"})
    assert r.status_code == 422
    err = r.json()["error"]
    assert err["code"] == "validation_error"
    fields = {d["field"] for d in err["details"]}
    assert {"email", "display_name", "password"} <= fields


def test_password_needs_letter_and_digit(client):
    r = client.post("/api/auth/signup", json={**USER, "password": "onlyletters"})
    assert r.status_code == 422


def test_me_requires_login(client):
    r = client.get("/api/auth/me")
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "not_authenticated"


def test_login_logout_flow(client):
    client.post("/api/auth/signup", json=USER)
    client.cookies.clear()

    bad = client.post("/api/auth/login", json={"email": USER["email"], "password": "wrong-pass-1"})
    assert bad.status_code == 401
    assert bad.json()["error"]["message"] == "Incorrect email or password."

    ok = client.post("/api/auth/login", json={"email": "ADA@example.com", "password": USER["password"]})
    assert ok.status_code == 200
    assert client.get("/api/auth/me").status_code == 200

    assert client.post("/api/auth/logout").status_code == 204
    client.cookies.clear()
    assert client.get("/api/auth/me").status_code == 401


def test_revoked_token_is_rejected(client):
    client.post("/api/auth/signup", json=USER)
    token = client.cookies["jt_session"]
    client.post("/api/auth/logout")
    client.cookies.set("jt_session", token)
    r = client.get("/api/auth/me")
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "session_expired"


def test_unknown_email_gives_same_message(client):
    r = client.post("/api/auth/login", json={"email": "ghost@example.com", "password": "whatever1"})
    assert r.status_code == 401
    assert r.json()["error"]["message"] == "Incorrect email or password."


def test_login_throttle(client):
    client.post("/api/auth/signup", json=USER)
    client.cookies.clear()
    for _ in range(5):
        client.post("/api/auth/login", json={"email": USER["email"], "password": "wrong-pass-1"})
    r = client.post("/api/auth/login", json={"email": USER["email"], "password": USER["password"]})
    assert r.status_code == 429
    assert r.json()["error"]["code"] == "too_many_attempts"


def test_cookie_flags(client):
    r = client.post("/api/auth/signup", json=USER)
    header = r.headers["set-cookie"].lower()
    assert "httponly" in header
    assert "samesite=lax" in header

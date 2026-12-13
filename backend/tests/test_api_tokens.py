"""Personal API tokens: shown once, hashed at rest, revocable, and unable to mint more tokens."""

from fastapi.testclient import TestClient

from app.core.security import hash_token
from app.models import ApiToken


def _bearer(client: TestClient, token: str) -> TestClient:
    c = TestClient(client.app)  # no cookies: only the token authenticates
    c.headers["Authorization"] = f"Bearer {token}"
    return c


def test_token_lifecycle(logged_in, session_factory):
    r = logged_in.post("/api/tokens", json={"name": "CI", "expires_in_days": 30})
    assert r.status_code == 201
    tok = r.json()
    assert tok["token"].startswith("jt_") and tok["prefix"] == tok["token"][:10] and tok["expires_at"]
    # Only the hash is stored.
    with session_factory() as db:
        row = db.query(ApiToken).one()
    assert row.token_hash == hash_token(tok["token"]) and tok["token"] not in (row.token_hash, row.prefix)
    # Listing never shows the token again.
    listed = logged_in.get("/api/tokens").json()
    assert [t["name"] for t in listed] == ["CI"] and "token" not in listed[0]

    bot = _bearer(logged_in, tok["token"])
    me = bot.get("/api/auth/me")
    assert me.status_code == 200 and me.json()["email"]
    assert bot.get("/api/runs").status_code == 200
    assert logged_in.get("/api/tokens").json()[0]["last_used_at"]
    # A token can't create or revoke tokens.
    assert bot.post("/api/tokens", json={"name": "more"}).status_code == 403
    assert bot.delete(f"/api/tokens/{tok['id']}").status_code == 403

    assert logged_in.delete(f"/api/tokens/{tok['id']}").status_code == 204
    r = bot.get("/api/runs")
    assert r.status_code == 401 and r.json()["error"]["code"] == "invalid_token"
    assert logged_in.get("/api/tokens").json() == []


def test_bad_tokens_are_rejected(logged_in):
    for bad in ("nope", "jt_notarealtoken", ""):
        c = _bearer(logged_in, bad)
        assert c.get("/api/runs").status_code == 401


def test_tokens_belong_to_their_owner(logged_in, client):
    tok = logged_in.post("/api/tokens", json={"name": "mine", "expires_in_days": None}).json()
    assert tok["expires_at"] is None
    logged_in.post("/api/auth/logout")
    client.post(
        "/api/auth/signup",
        json={"email": "other@example.com", "password": "another-pass-1", "display_name": "O"},
    )
    assert client.get("/api/tokens").json() == []
    assert client.delete(f"/api/tokens/{tok['id']}").status_code == 404

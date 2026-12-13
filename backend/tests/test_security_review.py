"""Security properties that must hold for every endpoint, not just the ones written so far."""

import re
import sqlite3

import pytest
from starlette.websockets import WebSocketDisconnect

from tests.conftest import USER

PUBLIC = {
    ("GET", "/api/health"),
    ("GET", "/api/ready"),
    ("GET", "/api/auth/config"),
    ("POST", "/api/auth/signup"),
    ("POST", "/api/auth/login"),
    ("POST", "/api/auth/logout"),
}


def _routes(app):
    """Every HTTP endpoint, from the app's own OpenAPI schema (covers nested routers too)."""
    for path, ops in app.openapi()["paths"].items():
        for method in ops:
            yield method.upper(), path


def test_every_api_route_requires_login(client):
    """Walks the real route table, so a new endpoint that forgets authentication fails this test."""
    checked = 0
    for method, path in _routes(client.app):
        if (method, path) in PUBLIC or not path.startswith("/api/"):
            continue
        url = re.sub(r"\{[^}]+\}", "00000000-0000-0000-0000-000000000000", path).replace(
            "report.00000000-0000-0000-0000-000000000000", "report.md"
        )
        r = client.request(method, url, json={})
        assert r.status_code == 401, f"{method} {path} answered {r.status_code} without a session"
        checked += 1
    assert checked > 50


def test_websocket_requires_login(client):
    with pytest.raises(WebSocketDisconnect) as e, client.websocket_connect("/api/ws"):
        pass
    assert e.value.code == 4401


def test_responses_never_leak_secrets(client, session_factory, settings):
    r = client.post("/api/auth/signup", json=USER)
    token = client.cookies.get(settings.session_cookie_name)
    assert token
    texts = [r.text, client.get("/api/auth/me").text, client.get("/api/settings").text]
    for t in texts:
        assert "argon2" not in t and "password" not in t.lower() and token not in t
    # Only a hash of the session token is stored.
    db_path = settings.database_url.removeprefix("sqlite:///")
    con = sqlite3.connect(db_path)
    dump = "\n".join(con.iterdump())
    con.close()
    assert token not in dump and "$argon2id$" in dump


def test_session_cookie_flags(client, settings):
    r = client.post("/api/auth/signup", json=USER)
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=lax" in cookie and "path=/" in cookie


def test_cross_site_requests_are_blocked(logged_in):
    c = logged_in
    # A page on another local port, carrying the session cookie.
    evil = {"Origin": "http://localhost:3000"}
    r = c.post("/api/datasets/samples", headers=evil)
    assert r.status_code == 403 and r.json()["error"]["code"] == "bad_origin"
    assert c.delete("/api/datasets/some-id", headers=evil).status_code == 403
    assert c.post("/api/datasets/samples", headers={"Origin": "null"}).status_code == 403
    # Reads aren't blocked (CORS already keeps other sites from reading responses).
    assert c.get("/api/datasets", headers=evil).status_code == 200
    # The app's own origin, the allowed dev origins and non-browser clients still work.
    assert c.post("/api/datasets/samples", headers={"Origin": "http://testserver"}).status_code in (200, 201)
    assert c.post("/api/datasets/samples", headers={"Origin": "http://localhost:5173"}).status_code in (
        200,
        201,
    )
    assert c.post("/api/datasets/samples").status_code in (200, 201)


def test_cross_site_websocket_is_blocked(logged_in):
    with (
        pytest.raises(WebSocketDisconnect) as e,
        logged_in.websocket_connect("/api/ws", headers={"Origin": "http://localhost:3000"}),
    ):
        pass
    assert e.value.code == 4403
    with logged_in.websocket_connect("/api/ws", headers={"Origin": "http://testserver"}) as ws:
        assert ws.receive_json()["type"] == "hello"


def test_security_headers(client):
    h = client.get("/api/health").headers
    assert h["x-content-type-options"] == "nosniff"
    assert h["x-frame-options"] == "DENY"
    assert h["referrer-policy"] == "no-referrer"


def test_upload_size_limit(logged_in, monkeypatch):
    from app.datasets import parsing

    monkeypatch.setattr(parsing, "MAX_BYTES", 1000)
    r = logged_in.post(
        "/api/datasets/preview", files={"file": ("big.csv", b"prompt\n" + b"x" * 2000, "text/csv")}
    )
    assert r.status_code == 413


def test_origin_rule_unit():
    from app.core.origin import origin_allowed

    allowed = ["http://localhost:5173"]
    assert origin_allowed(None, "127.0.0.1:8000", allowed)
    assert origin_allowed("http://localhost:5173", "127.0.0.1:8000", allowed)
    assert origin_allowed("http://127.0.0.1:8000", "127.0.0.1:8000", allowed)  # same host
    assert not origin_allowed("null", "127.0.0.1:8000", allowed)
    assert not origin_allowed("http://evil.example", "127.0.0.1:8000", allowed)
    assert not origin_allowed("http://127.0.0.1:8000.evil.example", "127.0.0.1:8000", allowed)

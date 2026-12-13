"""Sign-up control for public servers, the admin create-user command, readiness and JSON logs."""

import io
import json
import logging

from fastapi.testclient import TestClient

from app import cli
from app.core.config import Settings, get_settings
from app.core.db import get_db
from app.core.logging import JsonFormatter
from app.main import create_app

A = {"email": "admin@example.com", "display_name": "Admin", "password": "correct-horse-9"}
B = {"email": "bob@example.com", "display_name": "Bob", "password": "correct-horse-9"}


def _app(tmp_path, session_factory, fake, mode):
    s = Settings(
        database_url=f"sqlite:///{(tmp_path / 'test.db').as_posix()}",
        run_migrations_on_startup=False,
        frontend_dist="off",
        signup_mode=mode,
    )
    app = create_app(s, session_factory=session_factory, ollama=fake.client())

    def _db():
        db = session_factory()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _db
    app.dependency_overrides[get_settings] = lambda: s
    return TestClient(app)


def test_first_only_lets_the_admin_in_then_closes(tmp_path, session_factory, fake):
    with _app(tmp_path, session_factory, fake, "first_only") as c:
        assert c.get("/api/auth/config").json() == {"signup": True}
        assert c.post("/api/auth/signup", json=A).status_code == 201
        c.cookies.clear()
        assert c.get("/api/auth/config").json() == {"signup": False}
        r = c.post("/api/auth/signup", json=B)
        assert r.status_code == 403 and r.json()["error"]["code"] == "signup_closed"


def test_closed_and_the_admin_command(tmp_path, session_factory, fake, monkeypatch, capsys):
    with _app(tmp_path, session_factory, fake, "closed") as c:
        assert c.post("/api/auth/signup", json=A).status_code == 403
        monkeypatch.setattr(cli, "SessionLocal", session_factory)
        monkeypatch.setattr("sys.stdin", io.StringIO("short\n"))
        assert cli.main(["create-user", B["email"], "--name", "Bob", "--password-stdin"]) == 1
        monkeypatch.setattr("sys.stdin", io.StringIO(B["password"] + "\n"))
        assert cli.main(["create-user", B["email"], "--name", "Bob", "--password-stdin"]) == 0
        assert "Account created" in capsys.readouterr().out
        r = c.post("/api/auth/login", json={"email": B["email"], "password": B["password"]})
        assert r.status_code == 200
        log = c.get("/api/audit").json()["items"]
        assert [e["action"] for e in log][-1] == "auth.signup" and log[-1]["via"] == "cli"


def test_ready_reports_schema_and_ollama(client, fake):
    r = client.get("/api/ready")
    assert r.status_code == 200
    body = r.json()
    assert body["database"] == "ok" and body["schema"] == "ok" and body["ollama"] == "ok" and body["version"]
    fake.offline = True
    assert client.get("/api/ready").json()["ollama"] == "unreachable"  # reported, not fatal
    assert client.get("/api/ready").status_code == 200


def test_json_logs():
    rec = logging.LogRecord("judgetrust", logging.INFO, __file__, 1, "run %s done", ("r1",), None)
    out = json.loads(JsonFormatter().format(rec))
    assert out["message"] == "run r1 done" and out["level"] == "INFO" and out["logger"] == "judgetrust"


def test_api_docs_are_off_in_production(tmp_path, session_factory, fake):
    s = Settings(
        database_url=f"sqlite:///{(tmp_path / 'test.db').as_posix()}",
        run_migrations_on_startup=False,
        frontend_dist="off",
        environment="production",
    )
    with TestClient(create_app(s, session_factory=session_factory, ollama=fake.client())) as c:
        assert c.get("/docs").status_code == 404 and c.get("/openapi.json").status_code == 404

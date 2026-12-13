"""Production mode: one process serves the API and the built frontend."""

from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


def _client(tmp_path, session_factory, fake):
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<!doctype html><title>JudgeTrust</title>", encoding="utf-8")
    (dist / "assets" / "app-abc123.js").write_text("console.log(1)", encoding="utf-8")
    (tmp_path / "secret.txt").write_text("nope", encoding="utf-8")
    s = Settings(
        database_url=f"sqlite:///{(tmp_path / 'test.db').as_posix()}",
        run_migrations_on_startup=False,
        frontend_dist=str(dist),
    )
    return TestClient(create_app(s, session_factory=session_factory, ollama=fake.client()))


def test_serves_app_pages_assets_and_api(tmp_path, session_factory, fake):
    with _client(tmp_path, session_factory, fake) as c:
        for page in ("/", "/app/runs/123", "/login"):
            r = c.get(page)
            assert r.status_code == 200 and "<title>JudgeTrust" in r.text
            assert r.headers["cache-control"] == "no-cache"
        a = c.get("/assets/app-abc123.js")
        assert a.status_code == 200 and "immutable" in a.headers["cache-control"]
        assert c.get("/assets/missing.js").status_code == 404
        # API routes win, and unknown API paths stay JSON 404s, not the app page.
        assert c.get("/api/health").status_code == 200
        r = c.get("/api/nope")
        assert r.status_code == 404 and r.json()["error"]["code"]
        # No escaping the build folder.
        assert "nope" not in c.get("/../secret.txt").text
        assert "nope" not in c.get("/%2e%2e/secret.txt").text

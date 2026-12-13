import time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app.core.config import Settings, get_settings
from app.core.db import get_db, make_engine
from app.main import create_app
from app.migrations import upgrade_to_head
from tests.fake_ollama import FakeOllama


@pytest.fixture
def settings(tmp_path) -> Settings:
    return Settings(
        database_url=f"sqlite:///{(tmp_path / 'test.db').as_posix()}",
        run_migrations_on_startup=False,
        ollama_url="http://fake-ollama",
        ollama_timeout_s=1.0,
        frontend_dist="off",
    )


@pytest.fixture
def session_factory(settings):
    upgrade_to_head(settings.database_url)  # tests run against the real migrations
    engine = make_engine(settings.database_url)
    yield sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    engine.dispose()


@pytest.fixture
def fake() -> FakeOllama:
    return FakeOllama()


@pytest.fixture
def client(settings, session_factory, fake):
    app = create_app(settings, session_factory=session_factory, ollama=fake.client(), retry_backoff_s=0)

    def _db():
        db = session_factory()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _db
    app.dependency_overrides[get_settings] = lambda: settings
    with TestClient(app) as c:
        yield c


USER = {"email": "Ada@Example.com", "display_name": "Ada", "password": "correct-horse-9"}


@pytest.fixture
def logged_in(client):
    r = client.post("/api/auth/signup", json=USER)
    assert r.status_code == 201, r.text
    return client


def wait_for_run(client, run_id: str, statuses: set[str], timeout: float = 15.0) -> dict:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        r = client.get(f"/api/runs/{run_id}").json()
        if r["status"] in statuses:
            return r
        time.sleep(0.05)
    raise AssertionError(f"run {run_id} never reached {statuses}; last: {r['status']}")

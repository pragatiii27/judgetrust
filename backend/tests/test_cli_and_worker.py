"""The admin CLI, and the worker's resilience to unexpected errors."""

import pytest

from app import cli
from tests.conftest import USER, wait_for_run


@pytest.fixture
def cli_db(monkeypatch, session_factory, client):
    """Point the CLI at the test database, with one account in it."""
    client.post("/api/auth/signup", json=USER)
    monkeypatch.setattr(cli, "SessionLocal", session_factory)
    return session_factory


def _passwords(monkeypatch, *answers):
    it = iter(answers)
    monkeypatch.setattr(cli.getpass, "getpass", lambda prompt="": next(it))


def test_reset_password_then_login(cli_db, monkeypatch, client, capsys):
    _passwords(monkeypatch, "brand-new-pass-42", "brand-new-pass-42")
    assert cli.main(["reset-password", USER["email"]]) == 0
    assert "Password updated" in capsys.readouterr().out
    assert (
        client.post(
            "/api/auth/login", json={"email": USER["email"], "password": USER["password"]}
        ).status_code
        == 401
    )
    assert (
        client.post(
            "/api/auth/login", json={"email": USER["email"], "password": "brand-new-pass-42"}
        ).status_code
        == 200
    )


@pytest.mark.parametrize(
    "answers,message",
    [
        (("one-password-11", "another-pass-22"), "do not match"),
        (("abc1", "abc1"), "at least 8"),
        (("a1" * 129, "a1" * 129), "at most 256"),
        (("onlyletters", "onlyletters"), "one letter and one number"),
    ],
)
def test_reset_password_rejects_bad_input(cli_db, monkeypatch, capsys, answers, message):
    _passwords(monkeypatch, *answers)
    assert cli.main(["reset-password", USER["email"]]) == 1
    assert message in capsys.readouterr().err


def test_reset_password_unknown_account(cli_db, monkeypatch, capsys):
    _passwords(monkeypatch, "brand-new-pass-42", "brand-new-pass-42")
    assert cli.main(["reset-password", "nobody@example.com"]) == 1
    assert capsys.readouterr().err.strip()


def test_migrate_command(monkeypatch, tmp_path, capsys):
    from app.core import config

    monkeypatch.setattr(
        cli,
        "get_settings",
        lambda: config.Settings(database_url=f"sqlite:///{(tmp_path / 'm.db').as_posix()}"),
    )
    assert cli.main(["migrate"]) == 0 and "up to date" in capsys.readouterr().out
    assert (tmp_path / "m.db").exists()


def test_worker_survives_an_internal_error(logged_in, fake, monkeypatch):
    """A bug inside one run marks that run failed (with the reason) and the queue keeps going."""
    c = logged_in
    vid = next(d for d in c.post("/api/datasets/samples").json() if "Question" in d["name"])["latest"]["id"]
    body = {
        "name": "x",
        "target_model": "tiny-target:1b",
        "judge_model": "tiny-judge:1b",
        "dataset_version_id": vid,
        "criteria": ["relevance"],
        "execution": {"max_cases": 2},
    }
    runner = c.app.state.runner
    original = runner._judge_phase
    calls = {"n": 0}

    async def boom(db, run):
        calls["n"] += 1
        if calls["n"] == 1:
            raise RuntimeError("simulated bug")
        return await original(db, run)

    monkeypatch.setattr(runner, "_judge_phase", boom)
    first = c.post("/api/evaluations", json=body).json()
    second = c.post("/api/evaluations", json=body).json()
    failed = wait_for_run(c, first["id"], {"failed"})
    assert "simulated bug" in failed["error"]
    assert wait_for_run(c, second["id"], {"completed"})["counts"]["pass"] == 2
    logs = [e["message"] for e in c.get(f"/api/runs/{first['id']}/logs").json()]
    assert any("Internal error: simulated bug" in m for m in logs)


def test_seed_command_fills_the_only_account_without_a_password(cli_db, client, capsys):
    from fastapi.testclient import TestClient

    fresh = TestClient(client.app)  # no cookies: the command signs in by itself
    assert cli._seed(None, "", 1, client=fresh) == 0
    out = capsys.readouterr().out
    assert f"Filling {USER['email'].lower()}" in out and "Imported 2 real garak reports" in out
    runs = client.get("/api/runs", params={"page_size": 100}).json()["items"]
    assert {r["kind"] for r in runs} >= {"evaluation", "security", "comparison", "adaptive", "bias"}
    # Every seeded run says what it is.
    assert all(r["description"] for r in runs)
    # The temporary session is gone afterwards.
    assert fresh.get("/api/auth/me").status_code == 401


def test_seed_command_needs_a_known_account(cli_db, capsys):
    assert cli._seed("nobody@example.com", "", 1) == 1
    assert "No account" in capsys.readouterr().err

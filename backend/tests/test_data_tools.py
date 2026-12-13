"""Backup, restore and export: command-line only, and exports never carry credentials."""

import json
import sqlite3

import pytest

from app import cli
from app import data_tools as dt
from tests.conftest import wait_for_run


def test_backup_restore_round_trip(settings, logged_in, tmp_path):
    url = settings.database_url
    src = dt.db_path(url)
    out = dt.backup(url, tmp_path / "b" / "copy.db")
    assert sqlite3.connect(out).execute("SELECT count(*) FROM users").fetchone()[0] == 1
    with pytest.raises(dt.DataToolError, match="already exists"):
        dt.backup(url, out)
    junk = tmp_path / "junk.db"
    junk.write_text("not a database", encoding="utf-8")
    with pytest.raises(dt.DataToolError, match="not a JudgeTrust database"):
        dt.restore(url, junk)

    # Restore a backup taken before a second account existed.
    logged_in.post("/api/auth/logout")
    logged_in.post(
        "/api/auth/signup",
        json={"email": "b@example.com", "display_name": "B", "password": "correct-horse-9"},
    )
    dst, kept = dt.restore(url, out)
    assert dst == src and kept.exists()
    assert sqlite3.connect(dst).execute("SELECT count(*) FROM users").fetchone()[0] == 1
    assert sqlite3.connect(kept).execute("SELECT count(*) FROM users").fetchone()[0] == 2


def test_export_has_the_work_but_no_secrets(logged_in, session_factory, fake, tmp_path, monkeypatch):
    c = logged_in
    c.post("/api/tokens", json={"name": "CI", "expires_in_days": 30})
    vid = next(d for d in c.post("/api/datasets/samples").json() if "Question" in d["name"])["latest"]["id"]
    run = c.post(
        "/api/evaluations",
        json={
            "name": "E",
            "target_model": "tiny-target:1b",
            "judge_model": "tiny-judge:1b",
            "dataset_version_id": vid,
            "criteria": ["correctness"],
            "execution": {"max_retries": 0, "timeout_s": 10, "max_cases": 3},
        },
    ).json()
    wait_for_run(c, run["id"], {"completed"})

    monkeypatch.setattr(cli, "SessionLocal", session_factory)
    out = tmp_path / "ws.json"
    assert cli.main(["export", "-o", str(out)]) == 0
    text = out.read_text(encoding="utf-8")
    data = json.loads(text)
    assert data["counts"]["runs"] == 1 and data["counts"]["test_cases"] == 3
    assert data["counts"]["model_responses"] >= 3 and data["counts"]["judge_evaluations"] >= 3
    assert data["counts"]["datasets"] == 3
    assert not {"users", "sessions", "api_tokens"} & data["tables"].keys()
    with session_factory() as db:
        from app.models import User

        hashes = [u.password_hash for u in db.query(User)]
    assert hashes and not any(h in text for h in hashes)

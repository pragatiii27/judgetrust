"""The demo-site snapshot: real recorded responses, no secrets, and no side effects on labelling."""

import json

from sqlalchemy import select

from app import demo_snapshot
from app.models import JudgeReveal
from tests.conftest import USER, wait_for_run


def test_snapshot_records_real_results_without_secrets(
    logged_in, session_factory, settings, tmp_path, monkeypatch
):
    c = logged_in
    vid = next(d for d in c.post("/api/datasets/samples").json() if "Question" in d["name"])["latest"]["id"]
    run = c.post(
        "/api/evaluations",
        json={
            "name": "Snap",
            "target_model": "tiny-target:1b",
            "judge_model": "tiny-judge:1b",
            "dataset_version_id": vid,
            "criteria": ["correctness"],
            "execution": {"max_retries": 0, "timeout_s": 10, "max_cases": 3},
        },
    ).json()
    wait_for_run(c, run["id"], {"completed"})
    c.post("/api/tokens", json={"name": "CI", "expires_in_days": 30})

    monkeypatch.setattr(demo_snapshot, "SessionLocal", session_factory)
    monkeypatch.setattr(demo_snapshot, "get_settings", lambda: settings)
    out = tmp_path / "demo"
    meta = demo_snapshot.record(None, out, client=c)
    assert meta["runs"] == 1 and meta["files"] == 4

    snap = json.loads((out / "snapshot.json").read_text(encoding="utf-8"))
    text = json.dumps(snap)
    api = snap["api"]
    assert api[f"/api/runs/{run['id']}"]["body"]["id"] == run["id"]
    assert api[f"/api/runs/{run['id']}/gate?min_pass_rate=0.8"]["status"] == 200
    assert len(snap["collections"][f"/api/runs/{run['id']}/cases"]) == 3
    assert any(k.startswith(f"/api/runs/{run['id']}/cases/") for k in api)
    assert (out / "files" / "api" / "runs" / run["id"] / "report.html").is_file()
    # No secrets or personal data.
    assert USER["email"].lower() not in text.lower()
    assert api["/api/tokens"]["body"] == [] and api["/api/audit"]["body"]["items"] == []
    assert "jt_" not in text
    # Recording opened every case, but that must not count as the person having seen the judge.
    with session_factory() as db:
        assert db.scalars(select(JudgeReveal)).all() == []


def test_key_matches_the_site():
    assert demo_snapshot.key("/api/x", {"b": 2, "a": "1", "c": ""}) == "/api/x?a=1&b=2"
    assert demo_snapshot.key("/api/m", {"judge_model": "qwen3:4b"}) == "/api/m?judge_model=qwen3:4b"

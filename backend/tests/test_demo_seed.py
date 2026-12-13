"""The demo seed script: real runs through the API (here against the Ollama test double)."""

import pytest

from app import demo


def _m(name, ps=None, size=0):
    return {"name": name, "parameter_size": ps, "size_bytes": size}


def test_picks_smallest_target_and_largest_judge_up_to_9b():
    models = [
        _m("big:70b", "70B"),
        _m("small:1.5b", "1.5B"),
        _m("mid:7b", "7.6B"),
        _m("nomic-embed-text", "137M"),
    ]
    assert demo.pick_models(models, None, None) == ("small:1.5b", "mid:7b", ["small:1.5b", "mid:7b"])
    # Sizes in millions, and file size when Ollama doesn't say.
    assert demo.pick_models([_m("a", "270M"), _m("b", None, 3e9)], None, None)[:2] == ("a", "b")


def test_one_model_judges_itself_and_choices_are_checked():
    assert demo.pick_models([_m("only:3b", "3B")], None, None) == ("only:3b", "only:3b", [])
    with pytest.raises(demo.SeedError, match="isn't installed"):
        demo.pick_models([_m("only:3b", "3B")], "missing:1b", None)
    with pytest.raises(demo.SeedError, match="no chat models"):
        demo.pick_models([_m("nomic-embed-text", "137M")], None, None)


def test_seed_fills_every_module_with_real_runs(client, capsys):
    assert demo.main(["--cases", "2"], client=client) == 0
    out = capsys.readouterr().out
    assert (
        "demo@example.com" in out
        and "Imported 2 real garak reports" in out
        and "Queued verbosity-bias test" in out
    )
    runs = client.get("/api/runs", params={"page_size": 100}).json()["items"]
    kinds = sorted({r["kind"] for r in runs})
    assert kinds == ["adaptive", "bias", "comparison", "evaluation", "security"]
    assert all(r["status"] == "completed" for r in runs)
    # Everything ran through the model (no made-up results), except the imported garak reports.
    ev = next(r for r in runs if r["kind"] == "evaluation")
    case = client.get(f"/api/runs/{ev['id']}/cases").json()["items"][0]
    detail = client.get(f"/api/runs/{ev['id']}/cases/{case['id']}").json()
    assert {x["role"] for x in detail["responses"]} >= {"target", "judge"}
    # No human labels are invented.
    assert client.get("/api/reliability/scopes").json()[0]["labeled"] == 0
    # Running it again logs into the same demo account.
    assert (
        demo.main(["--cases", "1", "--no-wait", "--skip", "comparison", "adaptive", "garak"], client=client)
        == 0
    )


def test_clear_errors(client, fake, capsys):
    fake.offline = True
    assert demo.main(["--cases", "1"], client=client) == 1
    assert "Ollama isn't reachable" in capsys.readouterr().err


def test_in_app_button_seeds_the_callers_own_workspace(logged_in, client, monkeypatch):
    """POST /api/demo/seed runs the same seeding for the logged-in user, in the background."""
    import time

    from fastapi.testclient import TestClient

    from app.api.routes import demo as demo_route

    # Its own client (the route closes it when done), carrying the same session cookie.
    monkeypatch.setattr(
        demo_route, "client_factory", lambda *_: TestClient(logged_in.app, cookies=dict(logged_in.cookies))
    )
    monkeypatch.setitem(demo_route._state, "status", "idle")
    r = logged_in.post("/api/demo/seed")
    assert r.status_code == 202 and r.json()["status"] == "running"
    # A second press while it runs is refused.
    assert logged_in.post("/api/demo/seed").status_code == 409
    for _ in range(300):
        st = logged_in.get("/api/demo/seed").json()
        if st["status"] != "running":
            break
        time.sleep(0.2)
    assert st["status"] == "done", st["lines"][-5:]
    assert any("Imported 2 real garak reports" in line for line in st["lines"])
    runs = logged_in.get("/api/runs", params={"page_size": 100}).json()["items"]
    assert {r["kind"] for r in runs} >= {"evaluation", "security", "bias"}
    # It filled the caller's account, not a demo account; no human labels were invented.
    assert logged_in.get("/api/reliability/scopes").json()[0]["labeled"] == 0


def test_seed_status_needs_login(client):
    assert client.get("/api/demo/seed").status_code == 401
    assert client.post("/api/demo/seed").status_code == 401

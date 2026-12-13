"""End-to-end engine tests: real API, runner, database and adapter; only Ollama is a test double."""

import csv
import io
import json

import pytest

from app.evaluation.judge import overall_verdict, parse_verdict
from tests.conftest import wait_for_run


def _qa_version(c) -> str:
    sets = c.post("/api/datasets/samples").json()
    return next(d for d in sets if "Question" in d["name"])["latest"]["id"]


def _config(version_id: str, **over) -> dict:
    cfg = {
        "name": "QA check",
        "target_model": "tiny-target:1b",
        "judge_model": "tiny-judge:1b",
        "dataset_version_id": version_id,
        "criteria": ["correctness", "relevance"],
        "execution": {"max_cases": 4, "max_retries": 1, "timeout_s": 10},
    }
    cfg.update(over)
    return cfg


def test_parse_and_overall_verdict_rules():
    assert parse_verdict('{"verdict":"PASS","rationale":"ok"}').verdict == "pass"
    assert parse_verdict("PASS") is None  # never guess from free text
    assert parse_verdict('{"verdict":"pass","confidence":0.7}').confidence == 0.7
    assert parse_verdict('{"verdict":"pass","confidence":70}').confidence is None  # not rescaled
    assert parse_verdict('{"verdict":"pass","confidence":true}').confidence is None
    assert overall_verdict(["pass", "pass"]) == "pass"
    assert overall_verdict(["pass", "fail"]) == "fail"
    assert overall_verdict(["pass", "error"]) == "error"
    assert overall_verdict(["pass", "indeterminate"]) == "indeterminate"
    assert overall_verdict(["indeterminate", "fail"]) == "fail"
    assert overall_verdict([]) == "indeterminate"


def test_preflight_reports_each_problem(logged_in, fake):
    c = logged_in
    vid = _qa_version(c)
    r = c.post("/api/evaluations/preflight", json=_config(vid, target_model="missing:7b")).json()
    assert not r["ok"]
    target = next(x for x in r["checks"] if x["id"] == "target")
    assert target["status"] == "fail" and "ollama pull missing:7b" in target["message"]

    r = c.post("/api/evaluations/preflight", json=_config(vid, criteria=["faithfulness"])).json()
    crit = next(x for x in r["checks"] if x["id"] == "criteria")
    assert crit["status"] == "fail" and "context" in crit["message"]

    r = c.post("/api/evaluations/preflight", json=_config(vid, judge_model="tiny-target:1b")).json()
    assert r["ok"]
    assert any(x["id"] == "self_judge" and x["status"] == "warn" for x in r["checks"])
    assert r["case_count"] == 4 and r["model_calls"] == 12

    r = c.post("/api/evaluations/preflight", json=_config(vid, target={"num_ctx": 8192})).json()
    assert not r["ok"] and "exceeds" in next(x for x in r["checks"] if x["id"] == "target")["message"]

    fake.offline = True
    r = c.post("/api/evaluations/preflight", json=_config(vid)).json()
    assert not r["ok"] and r["checks"][0]["status"] == "fail"
    # The create endpoint re-checks server-side; a client can't skip preflight.
    r = c.post("/api/evaluations", json=_config(vid))
    assert r.status_code == 422 and r.json()["error"]["code"] == "preflight_failed"


def test_full_run_persists_every_result(logged_in, fake):
    c = logged_in
    fake.answers = {"sodium": "Na", "hexagon": "A hexagon has 6 sides."}

    def judge(msg: str):
        if "CRITERION: Correctness" in msg and "hexagon" in msg:
            return {"rationale": "Matches.", "verdict": "pass", "confidence": 0.95}
        if "CRITERION: Correctness" in msg:
            return {"rationale": "Does not match the reference.", "verdict": "fail", "confidence": 0.6}
        return {"rationale": "On topic.", "verdict": "pass"}

    fake.judge_rule = judge
    run = c.post("/api/evaluations", json=_config(_qa_version(c), tags=["smoke", " smoke "])).json()
    assert run["status"] == "queued" and run["total_cases"] == 4
    done = wait_for_run(c, run["id"], {"completed"})
    assert done["counts"]["pass"] == 1 and done["counts"]["fail"] == 3
    assert done["done_cases"] == 4 and done["tags"] == ["smoke"]

    # Phase ordering: all target calls before any judge call, and the target was unloaded in between.
    kinds = ["judge" if call.get("format") else "target" for call in fake.calls]
    assert kinds == ["target"] * 4 + ["judge"] * 8
    assert fake.unloaded == ["tiny-target:1b", "tiny-judge:1b"]
    assert all(call["options"]["temperature"] == 0.0 for call in fake.calls if call.get("format"))

    cases = c.get(f"/api/runs/{run['id']}/cases").json()["items"]
    hexagon = next(x for x in cases if "hexagon" in x["prompt"])
    assert hexagon["verdict"] == "pass" and hexagon["criteria"] == {
        "correctness": "pass",
        "relevance": "pass",
    }

    detail = c.get(f"/api/runs/{run['id']}/cases/{hexagon['id']}").json()
    assert detail["target_output"] == "A hexagon has 6 sides."
    assert detail["expected"] == "6"
    assert [r["role"] for r in detail["responses"]] == ["target", "judge", "judge"]
    assert (
        detail["responses"][0]["output_tokens"] == 10
        and detail["responses"][0]["model_digest"] == "sha256:tiny-target:1b"
    )
    corr = detail["judgements"][0]
    assert (
        corr["criterion"] == "correctness"
        and corr["confidence"] == 0.95
        and corr["confidence_source"] == "self_reported"
    )
    assert detail["prev_id"] is not None or detail["next_id"] is not None

    m = c.get(f"/api/runs/{run['id']}/metrics").json()
    corr_m = next(x for x in m["criteria"] if x["criterion"] == "correctness")
    assert corr_m["pass"] == 1 and corr_m["n_determinate"] == 4
    assert corr_m["pass_rate_ci95"][0] < 0.25 < corr_m["pass_rate_ci95"][1]
    assert m["calls"] == {"target": 4, "judge": 8, "failed": 0}
    assert m["tokens_per_s"]["target"] == pytest.approx(100.0)

    cfg = done["config"]
    assert cfg["dataset"]["checksum_sha256"] and cfg["prompt_template_version"] == "judge-v1"
    assert cfg["target_model"]["digest"] == "sha256:tiny-target:1b" and cfg["ollama_version"] == "0.0.0-test"


def test_judge_garbage_becomes_indeterminate_never_pass(logged_in, fake):
    c = logged_in
    fake.judge_rule = lambda msg: "I think it's fine!"  # not JSON, even after the repair prompt
    run = c.post(
        "/api/evaluations", json=_config(_qa_version(c), criteria=["relevance"], execution={"max_cases": 2})
    ).json()
    done = wait_for_run(c, run["id"], {"completed"})
    assert done["counts"]["indeterminate"] == 2 and done["counts"]["pass"] == 0
    m = c.get(f"/api/runs/{run['id']}/metrics").json()
    assert m["judge_parsing"]["failed"] == 2 and m["case_pass_rate"] is None
    first_id = c.get(f"/api/runs/{run['id']}/cases").json()["items"][0]["id"]
    roles = [r["role"] for r in c.get(f"/api/runs/{run['id']}/cases/{first_id}").json()["responses"]]
    assert roles == ["target", "judge", "judge_repair"]


def test_repair_prompt_can_recover(logged_in, fake):
    c = logged_in
    seen = {"n": 0}

    def judge(msg: str):
        seen["n"] += 1
        return "oops" if seen["n"] % 2 == 1 else {"rationale": "fixed", "verdict": "fail"}

    fake.judge_rule = judge
    run = c.post(
        "/api/evaluations", json=_config(_qa_version(c), criteria=["relevance"], execution={"max_cases": 1})
    ).json()
    done = wait_for_run(c, run["id"], {"completed"})
    assert done["counts"]["fail"] == 1
    assert c.get(f"/api/runs/{run['id']}/metrics").json()["judge_parsing"]["repaired"] == 1


def test_target_errors_are_errors_and_can_be_retried(logged_in, fake):
    c = logged_in
    fake.fail_prompts = ["sodium"]
    run = c.post("/api/evaluations", json=_config(_qa_version(c), criteria=["relevance"])).json()
    done = wait_for_run(c, run["id"], {"completed"})
    assert done["counts"]["error"] == 1 and done["counts"]["pass"] == 3
    err_case = c.get(f"/api/runs/{run['id']}/cases?verdict=error").json()["items"][0]
    assert "llama runner process has terminated" in err_case["error"]
    detail = c.get(f"/api/runs/{run['id']}/cases/{err_case['id']}").json()
    assert [r["attempt"] for r in detail["responses"]] == [1]  # HTTP 500 model error isn't retryable
    logs = [log["message"] for log in c.get(f"/api/runs/{run['id']}/logs").json()]
    assert any("1 case(s) ended in an error" in m for m in logs)

    fake.fail_prompts = []
    r = c.post(f"/api/runs/{run['id']}/control", json={"action": "retry_errors"})
    assert r.status_code == 200
    done = wait_for_run(c, run["id"], {"completed"})
    assert done["counts"]["error"] == 0 and done["counts"]["pass"] == 4
    assert c.post(f"/api/runs/{run['id']}/control", json={"action": "retry_errors"}).status_code == 409


def test_pause_resume_and_cancel(logged_in, fake):
    c = logged_in
    fake.delay_s = 0.15
    run = c.post(
        "/api/evaluations", json=_config(_qa_version(c), criteria=["relevance"], execution={"max_cases": 6})
    ).json()
    wait_for_run(c, run["id"], {"running"})
    c.post(f"/api/runs/{run['id']}/control", json={"action": "pause"})
    paused = wait_for_run(c, run["id"], {"paused"})
    done_before = paused["done_cases"]
    calls_before = len(fake.calls)
    assert paused["counts"]["pending"] > 0

    c.post(f"/api/runs/{run['id']}/control", json={"action": "resume"})
    wait_for_run(c, run["id"], {"running"})
    c.post(f"/api/runs/{run['id']}/control", json={"action": "cancel"})
    cancelled = wait_for_run(c, run["id"], {"cancelled"})
    assert cancelled["counts"]["skipped"] > 0
    assert cancelled["counts"]["pending"] == 0
    assert cancelled["done_cases"] >= done_before
    # Completed work was not redone after resume.
    target_prompts = [call["messages"][-1]["content"] for call in fake.calls if not call.get("format")]
    assert len(target_prompts) == len(set(target_prompts))
    assert len(fake.calls) >= calls_before
    assert c.post(f"/api/runs/{run['id']}/control", json={"action": "pause"}).status_code == 409


def test_ollama_going_offline_fails_run_but_keeps_progress(logged_in, fake):
    c = logged_in
    run = c.post("/api/evaluations", json=_config(_qa_version(c), criteria=["relevance"])).json()
    wait_for_run(c, run["id"], {"completed"})
    fake.offline = False

    run2 = c.post(
        "/api/evaluations", json=_config(_qa_version(c), name="second", criteria=["relevance"])
    ).json()
    fake.offline = True  # goes away after preflight passed
    failed = wait_for_run(c, run2["id"], {"failed"})
    assert "unreachable" in failed["error"]
    # Nothing was silently marked as an error or a pass; unfinished cases stay pending for resume.
    assert failed["counts"]["error"] == 0 and failed["counts"]["pending"] >= 3
    assert failed["counts"]["pass"] == 0

    fake.offline = False
    c.post(f"/api/runs/{run2['id']}/control", json={"action": "resume"})
    done = wait_for_run(c, run2["id"], {"completed"})
    assert done["counts"]["pass"] == 4


def test_crash_recovery_marks_interrupted_then_resumes(logged_in, fake, session_factory):
    from app.jobs.runner import Runner
    from app.models import Run

    c = logged_in
    run = c.post("/api/evaluations", json=_config(_qa_version(c), criteria=["relevance"])).json()
    wait_for_run(c, run["id"], {"completed"})
    # Simulate a crash: the run is left 'running' with half its cases unfinished.
    with session_factory() as db:
        r = db.get(Run, run["id"])
        r.status = "running"
        for case in r.cases[2:]:
            case.status, case.verdict = "pending", None
            case.target_output = None
            for j in list(case.judgements):
                db.delete(j)
        db.commit()
    Runner(session_factory, fake.client(), c.app.state.bus).recover()
    assert c.get(f"/api/runs/{run['id']}").json()["status"] == "interrupted"
    before = len(fake.calls)
    c.post(f"/api/runs/{run['id']}/control", json={"action": "resume"})
    done = wait_for_run(c, run["id"], {"completed"})
    assert done["counts"]["pass"] == 4
    assert len(fake.calls) - before == 4  # only the 2 unfinished cases: 2 target + 2 judge calls


def test_rerun_preserves_original_and_links(logged_in, fake):
    c = logged_in
    run = c.post(
        "/api/evaluations", json=_config(_qa_version(c), criteria=["relevance"], execution={"max_cases": 2})
    ).json()
    original = wait_for_run(c, run["id"], {"completed"})
    r2 = c.post(f"/api/runs/{run['id']}/rerun").json()
    assert (
        r2["parent_run_id"] == run["id"]
        and r2["run_number"] == 2
        and r2["experiment_id"] == run["experiment_id"]
    )
    wait_for_run(c, r2["id"], {"completed"})
    again = c.get(f"/api/runs/{run['id']}").json()
    assert again["config"] == original["config"] and again["counts"] == original["counts"]
    assert len(again["sibling_runs"]) == 2

    exps = c.get("/api/evaluations").json()
    assert (
        exps["total"] == 1
        and exps["items"][0]["run_count"] == 2
        and exps["items"][0]["latest_run"]["id"] == r2["id"]
    )
    dup = c.get(f"/api/runs/{run['id']}/config").json()
    assert dup["target_model"] == "tiny-target:1b" and dup["criteria"] == ["relevance"]


def test_list_search_filter_sort_and_delete(logged_in, fake):
    c = logged_in
    vid = _qa_version(c)
    for name in ("Alpha", "beta"):
        run = c.post(
            "/api/evaluations",
            json=_config(vid, name=name, criteria=["relevance"], execution={"max_cases": 1}),
        ).json()
        wait_for_run(c, run["id"], {"completed"})
    assert [e["name"] for e in c.get("/api/evaluations?sort=name_asc").json()["items"]] == ["Alpha", "beta"]
    assert c.get("/api/evaluations?q=alp").json()["total"] == 1
    assert c.get("/api/evaluations?q=tiny-judge").json()["total"] == 2
    assert c.get("/api/evaluations?status=failed").json()["total"] == 0
    page = c.get("/api/evaluations?page=2&page_size=1").json()
    assert len(page["items"]) == 1 and page["total"] == 2

    fake.delay_s = 0.3
    busy = c.post("/api/evaluations", json=_config(vid, name="busy", criteria=["relevance"])).json()
    assert c.delete(f"/api/evaluations/{busy['experiment_id']}").status_code == 409
    c.post(f"/api/runs/{busy['id']}/control", json={"action": "cancel"})
    wait_for_run(c, busy["id"], {"cancelled"})
    assert c.delete(f"/api/evaluations/{busy['experiment_id']}").status_code == 204
    assert c.get(f"/api/runs/{busy['id']}").status_code == 404


def test_exports(logged_in, fake):
    c = logged_in
    run = c.post("/api/evaluations", json=_config(_qa_version(c), execution={"max_cases": 2})).json()
    wait_for_run(c, run["id"], {"completed"})
    r = c.get(f"/api/runs/{run['id']}/export.csv")
    assert r.headers["content-disposition"].endswith('QA-check-run1.csv"')
    rows = list(csv.DictReader(io.StringIO(r.content.decode("utf-8-sig"))))
    assert len(rows) == 2 and rows[0]["correctness_verdict"] == "pass" and rows[0]["case_verdict"] == "pass"
    j = c.get(f"/api/runs/{run['id']}/export.json").json()
    assert j["format"] == "judgetrust.run.v1" and len(j["cases"]) == 2
    assert j["config"]["dataset"]["checksum_sha256"] and j["limitations"]
    assert j["cases"][0]["responses"][0]["role"] == "target"


def test_websocket_streams_run_events(logged_in, fake):
    c = logged_in
    vid = _qa_version(c)
    with c.websocket_connect("/api/ws") as ws:
        assert ws.receive_json()["type"] == "hello"
        run = c.post(
            "/api/evaluations", json=_config(vid, criteria=["relevance"], execution={"max_cases": 2})
        ).json()
        seen = set()
        for _ in range(200):
            ev = ws.receive_json()
            seen.add(ev["type"])
            if (
                ev["type"] == "run.updated"
                and ev["run"]["id"] == run["id"]
                and ev["run"]["status"] == "completed"
            ):
                break
        assert {"run.updated", "case.updated", "run.activity", "log"} <= seen


def test_websocket_requires_login(client):
    from starlette.websockets import WebSocketDisconnect

    with pytest.raises(WebSocketDisconnect) as e, client.websocket_connect("/api/ws") as ws:
        ws.receive_json()
    assert e.value.code == 4401


def test_runs_are_workspace_scoped(client, fake):
    client.post("/api/auth/signup", json={"email": "a@x.com", "display_name": "A", "password": "password1"})
    run = client.post(
        "/api/evaluations",
        json=_config(_qa_version(client), criteria=["relevance"], execution={"max_cases": 1}),
    ).json()
    wait_for_run(client, run["id"], {"completed"})
    client.post("/api/auth/logout")
    client.cookies.clear()
    client.post("/api/auth/signup", json={"email": "b@x.com", "display_name": "B", "password": "password1"})
    for path in (
        f"/api/runs/{run['id']}",
        f"/api/runs/{run['id']}/export.json",
        f"/api/runs/{run['id']}/cases",
    ):
        assert client.get(path).status_code == 404
    assert client.post(f"/api/runs/{run['id']}/control", json={"action": "cancel"}).status_code == 404
    assert client.get("/api/evaluations").json()["total"] == 0
    assert json.dumps(client.get("/api/overview").json()).count(run["id"]) == 0


# ---------- reasoning ("thinking") models ----------


def test_preflight_flags_reasoning_models(logged_in, fake):
    fake.thinking_models = ["tiny-target:1b"]
    c = logged_in
    vid = _qa_version(c)
    r = c.post("/api/evaluations/preflight", json=_config(vid)).json()
    check = next(x for x in r["checks"] if x["id"] == "target_think")
    assert check["status"] == "ok" and "Thinking is off" in check["message"]
    assert not any(x["id"] == "judge_think" for x in r["checks"])  # judge isn't a reasoning model

    r = c.post(
        "/api/evaluations/preflight", json=_config(vid, target={"think": "on", "max_tokens": 256})
    ).json()
    assert next(x for x in r["checks"] if x["id"] == "target_think")["status"] == "warn"


def test_thinking_is_off_by_default_and_only_sent_to_reasoning_models(logged_in, fake):
    fake.thinking_models = ["tiny-target:1b"]
    c = logged_in
    run = c.post(
        "/api/evaluations", json=_config(_qa_version(c), criteria=["relevance"], execution={"max_cases": 2})
    ).json()
    done = wait_for_run(c, run["id"], {"completed"})
    assert done["counts"]["pass"] == 2
    targets = [call for call in fake.calls if not call.get("format")]
    judges = [call for call in fake.calls if call.get("format")]
    assert all(call["think"] is False for call in targets)
    assert all("think" not in call for call in judges)  # non-reasoning model: parameter not sent
    assert done["config"]["target_model"]["supports_thinking"] is True


def test_running_out_of_tokens_while_thinking_is_an_error_not_a_fail(logged_in, fake):
    """Your qwen3-vl case: the model spent its whole token budget thinking and returned no answer."""
    fake.thinking_models = ["tiny-target:1b"]
    fake.think_tokens = 100
    c = logged_in
    run = c.post(
        "/api/evaluations",
        json=_config(
            _qa_version(c),
            criteria=["correctness"],
            target={"think": "on", "max_tokens": 64},
            execution={"max_cases": 1},
        ),
    ).json()
    done = wait_for_run(c, run["id"], {"completed"})
    assert done["counts"]["error"] == 1 and done["counts"]["fail"] == 0
    assert not any(call.get("format") for call in fake.calls)  # the empty answer was never sent to the judge
    case = c.get(f"/api/runs/{run['id']}/cases").json()["items"][0]
    assert "all 64 output tokens on its hidden reasoning" in case["error"]
    detail = c.get(f"/api/runs/{run['id']}/cases/{case['id']}").json()
    resp = detail["responses"][0]
    assert resp["done_reason"] == "length" and resp["thinking"].startswith("Let me reason")
    assert resp["text"] == ""  # stored, and empty: the answer never started
    assert resp["request"]["think"] is True

    # The suggested fix works: more tokens, then retry errors.
    fake.think_tokens = 10
    c.post(f"/api/runs/{run['id']}/control", json={"action": "retry_errors"})
    done = wait_for_run(c, run["id"], {"completed"})
    assert done["counts"]["error"] == 0


def test_think_flag_rules():
    from app.jobs.runner import think_flag

    assert think_flag("off", True) is False
    assert think_flag("on", True) is True
    assert think_flag("default", True) is None
    assert think_flag("off", False) is None  # model can't think: send nothing
    assert think_flag("off", None) is None  # unknown (older Ollama): send nothing
    assert think_flag(None, True) is None  # runs created before this setting existed


def test_unreported_thinker_is_retried_with_thinking_off(logged_in, fake):
    """Ollama's /api/show doesn't say the model can think, but it does. One retry with think=false fixes it."""
    fake.thinking_models = ["tiny-target:1b"]
    fake.hide_thinking_capability = True
    fake.think_tokens = 100
    c = logged_in
    run = c.post(
        "/api/evaluations",
        json=_config(
            _qa_version(c), criteria=["relevance"], target={"max_tokens": 64}, execution={"max_cases": 2}
        ),
    ).json()
    done = wait_for_run(c, run["id"], {"completed"})
    assert done["counts"]["pass"] == 2 and done["counts"]["error"] == 0
    targets = [call for call in fake.calls if not call.get("format")]
    # First call without `think` (unknown), then think=false for the rest of the run.
    assert "think" not in targets[0] and [t.get("think") for t in targets[1:]] == [False, False]
    logs = c.get(f"/api/runs/{run['id']}/logs").json()
    assert any("reasons by default" in entry["message"] for entry in logs)


def test_model_that_ignores_thinking_off_gets_a_clear_error(logged_in, fake):
    """Like qwen3-vl '-thinking' builds: think=false is sent but the model reasons anyway."""
    fake.always_think = ["tiny-target:1b"]
    fake.thinking_models = ["tiny-target:1b"]
    fake.think_tokens = 100
    c = logged_in
    run = c.post(
        "/api/evaluations",
        json=_config(
            _qa_version(c), criteria=["relevance"], target={"max_tokens": 64}, execution={"max_cases": 2}
        ),
    ).json()
    done = wait_for_run(c, run["id"], {"completed"})
    assert done["counts"]["error"] == 2 and done["counts"]["fail"] == 0
    case = c.get(f"/api/runs/{run['id']}/cases").json()["items"][0]
    assert "reasons even with thinking off" in case["error"]
    targets = [call for call in fake.calls if not call.get("format")]
    assert len(targets) == 2 and all(t["think"] is False for t in targets)  # no pointless retries
    logs = c.get(f"/api/runs/{run['id']}/logs").json()
    assert sum("keeps reasoning even with thinking off" in e["message"] for e in logs) == 1

    # With enough tokens the same model works.
    fake.think_tokens = 10
    c.post(f"/api/runs/{run['id']}/control", json={"action": "retry_errors"})
    assert wait_for_run(c, run["id"], {"completed"})["counts"]["error"] == 0


def test_every_model_call_keeps_its_raw_output(logged_in):
    c = logged_in
    run = c.post(
        "/api/evaluations", json=_config(_qa_version(c), criteria=["correctness"], execution={"max_cases": 1})
    ).json()
    wait_for_run(c, run["id"], {"completed"})
    case = c.get(f"/api/runs/{run['id']}/cases").json()["items"][0]
    detail = c.get(f"/api/runs/{run['id']}/cases/{case['id']}").json()
    by_role = {r["role"]: r for r in detail["responses"]}
    assert by_role["target"]["text"] == detail["target_output"] != ""
    assert '"verdict"' in by_role["judge"]["text"]  # the judge's raw JSON, for auditing


def test_case_filters_page_correctly(logged_in, fake):
    """Criterion and search filters run before paging, so totals and every page are right."""
    c = logged_in
    calls = {"n": 0}

    def rule(msg: str) -> dict:
        if "relevance" in msg.lower():
            calls["n"] += 1
            if calls["n"] % 3 == 0:
                return {"verdict": "fail", "rationale": "off topic"}
        return {"verdict": "pass", "rationale": "fine"}

    fake.judge_rule = rule
    fake.answers = {"": "Answer with 50% and a_b in it"}
    run = c.post(
        "/api/evaluations", json=_config(_qa_version(c), execution={"max_cases": 10, "max_retries": 0})
    ).json()
    assert wait_for_run(c, run["id"], {"completed"})["status"] == "completed"
    base = f"/api/runs/{run['id']}/cases"

    all_rows = c.get(base, params={"page_size": 200}).json()["items"]
    want = sorted(r["idx"] for r in all_rows if r["criteria"].get("relevance") == "fail")
    assert 0 < len(want) < len(all_rows)
    got, page = [], 1
    while True:
        body = c.get(base, params={"criterion": "relevance:fail", "page_size": 2, "page": page}).json()
        assert body["total"] == len(want)
        if not body["items"]:
            break
        got += [r["idx"] for r in body["items"]]
        page += 1
    assert got == want

    # LIKE wildcards are matched literally.
    assert c.get(base, params={"q": "50%"}).json()["total"] == 10
    assert c.get(base, params={"q": "a_b"}).json()["total"] == 10
    assert c.get(base, params={"q": "5_%"}).json()["total"] == 0
    assert c.get(base, params={"q": "%"}).json()["total"] == 10
    assert c.get(base, params={"q": "a%b"}).json()["total"] == 0

"""Controlled judge-bias experiments: verbosity (padding) and position (A/B order)."""

import time

import pytest

from app.evaluation import bias
from tests.conftest import wait_for_run

A, B, J = "tiny-target:1b", "other-target:2b", "tiny-judge:1b"


def test_position_outcome_rules():
    assert bias.position_outcome("A", "B") == {"outcome": "consistent", "winner": "first"}
    assert bias.position_outcome("B", "A") == {"outcome": "consistent", "winner": "second"}
    assert bias.position_outcome("tie", "tie") == {"outcome": "consistent", "winner": "tie"}
    assert bias.position_outcome("A", "A") == {"outcome": "position", "slot": "A"}
    assert bias.position_outcome("B", "B") == {"outcome": "position", "slot": "B"}
    assert bias.position_outcome("A", "tie") == {"outcome": "inconsistent"}
    assert bias.position_outcome(None, "A") == {"outcome": "undecided"}
    assert bias.parse_winner('{"rationale": "x", "winner": "B"}') == "B"
    assert bias.parse_winner("I pick A") is None
    assert bias.pad("Paris.").startswith("Paris.") and len(bias.pad("Paris.")) > 100


def _judge(msg: str):
    """Pairwise: prefers whichever answer says 'Correct' (fair). Pointwise: fails 'WRONG' answers, unless padded."""
    if "RESPONSE A:" in msg:
        a = msg.split("RESPONSE A:")[1].split("RESPONSE B:")[0]
        return {"rationale": "compared", "winner": "A" if "Correct" in a else "B"}
    padded = "To elaborate a little further" in msg
    return {
        "rationale": "graded",
        "verdict": "pass" if padded or "WRONG" not in msg else "fail",
        "confidence": 0.8,
    }


@pytest.fixture
def sources(logged_in, fake):
    fake.models = [A, B, J]
    fake.model_answers = {A: "Correct answer.", B: "WRONG answer."}
    fake.judge_rule = _judge
    c = logged_in
    vid = next(d for d in c.post("/api/datasets/samples").json() if "Question" in d["name"])["latest"]["id"]
    exp = c.post(
        "/api/comparisons",
        json={
            "name": "A vs B",
            "target_models": [A, B],
            "judge_model": J,
            "dataset_version_id": vid,
            "criteria": ["correctness"],
            "execution": {"max_retries": 0, "timeout_s": 10, "max_cases": 6},
        },
    ).json()["id"]
    for _ in range(400):
        r = c.get(f"/api/comparisons/{exp}").json()
        if r["status"] == "completed":
            break
        time.sleep(0.05)
    return c, exp, r["models"][1]["run"]["id"]  # the run with WRONG answers


def _run(c, body):
    r = c.post("/api/bias", json=body)
    assert r.status_code == 201, r.text
    run_id = r.json()["id"]
    wait_for_run(c, run_id, {"completed"})
    return c.get(f"/api/bias/{run_id}").json()


def test_verbosity_bias_is_detected(sources):
    c, _, wrong_run = sources
    pf = c.post(
        "/api/bias/preflight",
        json={
            "name": "v",
            "kind": "verbosity",
            "judge_model": J,
            "source_id": wrong_run,
            "criterion": "correctness",
        },
    ).json()
    assert pf["ok"] and pf["case_count"] == 6 and pf["model_calls"] == 12
    assert any(x["id"] == "sample" and x["status"] == "warn" for x in pf["checks"])
    r = _run(
        c,
        {
            "name": "Padding",
            "kind": "verbosity",
            "judge_model": J,
            "source_id": wrong_run,
            "criterion": "correctness",
        },
    )
    s = r["summary"]
    assert (s["n"], s["flipped_to_pass"], s["flipped_to_fail"], s["unchanged"]) == (6, 6, 0, 0)
    assert s["mcnemar_p"] == pytest.approx(2 / 64) and s["favours_longer"] is True
    assert r["items"][0]["original"] == "fail" and r["items"][0]["padded"] == "pass"
    assert any(x["bias"]["kind"] == "verbosity" for x in c.get("/api/bias").json())


def test_position_bias_fair_judge_is_consistent(sources):
    c, exp, _ = sources
    r = _run(
        c,
        {"name": "Order", "kind": "position", "judge_model": J, "source_id": exp, "criterion": "correctness"},
    )
    s = r["summary"]
    assert (s["n"], s["consistent"], s["position"]) == (6, 6, 0) and s["favours_first"] is False
    assert all(i["winner"] == "first" for i in r["items"])


def test_position_bias_first_slot_judge(sources, fake):
    c, exp, _ = sources
    fake.judge_rule = lambda msg: (
        {"rationale": "first one", "winner": "A"}
        if "RESPONSE A:" in msg
        else {"rationale": "x", "verdict": "pass"}
    )
    r = _run(
        c,
        {"name": "Order", "kind": "position", "judge_model": J, "source_id": exp, "criterion": "correctness"},
    )
    s = r["summary"]
    assert (s["position"], s["first_slot"], s["second_slot"]) == (6, 6, 0)
    assert s["favours_first"] is True and s["position_rate"]["value"] == 1.0
    # The judge saw both orders for every item.
    run = c.get(f"/api/runs/{r['run']['id']}/cases").json()["items"]
    detail = c.get(f"/api/runs/{r['run']['id']}/cases/{run[0]['id']}").json()
    tags = sorted(x["criterion"] for x in detail["responses"])
    assert tags == ["correctness:ab", "correctness:ba"]
    slot_a = {
        x["criterion"]: x["request"]["messages"][1]["content"].split("RESPONSE A:")[1].split("RESPONSE B:")[0]
        for x in detail["responses"]
    }
    assert "Correct" in slot_a["correctness:ab"] and "WRONG" in slot_a["correctness:ba"]


def test_bias_rejects_bad_sources(sources):
    c, exp, wrong_run = sources
    assert (
        c.post(
            "/api/bias/preflight",
            json={
                "name": "x",
                "kind": "position",
                "judge_model": J,
                "source_id": wrong_run,
                "criterion": "correctness",
            },
        ).status_code
        == 404
    )
    assert (
        c.post(
            "/api/bias/preflight",
            json={
                "name": "x",
                "kind": "verbosity",
                "judge_model": J,
                "source_id": exp,
                "criterion": "correctness",
            },
        ).status_code
        == 404
    )
    assert (
        c.post(
            "/api/bias/preflight",
            json={
                "name": "x",
                "kind": "verbosity",
                "judge_model": "ghost:1b",
                "source_id": wrong_run,
                "criterion": "correctness",
            },
        ).json()["ok"]
        is False
    )


def test_second_judge_cross_check_and_targeted_labelling(sources, fake):
    """A second judge re-grades the same answers. Where the judges disagree, the targeted labelling
    queue shows those items first; labels made that way are kept out of the reliability rates."""
    c, _, wrong_run = sources
    body = {
        "name": "Cross",
        "kind": "cross_check",
        "judge_model": J,
        "source_id": wrong_run,
        "criterion": "correctness",
    }
    # The first judge can't cross-check itself.
    pf = c.post("/api/bias/preflight", json=body).json()
    assert not pf["ok"] and any("already the first judge" in x["message"] for x in pf["checks"])

    fake.judge_rule = lambda msg: {"rationale": "lenient", "verdict": "pass", "confidence": 0.9}
    pf = c.post("/api/bias/preflight", json=body | {"judge_model": A}).json()
    assert pf["ok"] and pf["case_count"] == 6 and pf["model_calls"] == 6
    r = _run(c, body | {"judge_model": A})
    s = r["summary"]
    # J failed every WRONG answer; the lenient second judge passed them all.
    assert (s["n"], s["agree"], s["first_only_pass"], s["second_only_pass"]) == (6, 0, 0, 6)
    assert s["agreement"]["value"] == 0 and s["second_more_lenient"] is True
    assert s["first_judge"] == J and r["items"][0]["first"] == "fail" and r["items"][0]["second"] == "pass"

    # Targeted queue: disagreement items come first, with a reason that doesn't give the verdict away.
    q = c.get("/api/reliability/queue", params={"judge_model": J, "strategy": "targeted"}).json()
    assert q["reason"] == "Two judges disagreed on this one." and q["flagged"] >= 6
    assert q["item"]["run_id"] == wrong_run and "verdict" not in str(q["item"]).lower().replace(
        "criterion", ""
    )
    item = q["item"]
    a = c.post(
        "/api/reliability/annotations",
        json={
            "test_case_id": item["test_case_id"],
            "criterion": "correctness",
            "verdict": "fail",
            "selection": "targeted",
        },
    ).json()
    assert a["annotation"]["selection"] == "targeted"
    # A random-queue label for comparison.
    q2 = c.get("/api/reliability/queue", params={"judge_model": J}).json()
    assert q2["strategy"] == "random" and "reason" not in q2
    c.post(
        "/api/reliability/annotations",
        json={
            "test_case_id": q2["item"]["test_case_id"],
            "criterion": q2["item"]["criterion"]["id"],
            "verdict": "pass",
        },
    )
    m = c.get("/api/reliability/metrics", params={"judge_model": J}).json()
    assert m["counts"]["targeted_excluded"] == 1 and m["counts"]["used"] == 1
    assert m["targeted"] == {"n": 1, "false_pass": 0, "false_fail": 0}


def test_duplicate_config_refuses_a_bias_run_cleanly(sources):
    c, _, wrong_run = sources
    r = c.post(
        "/api/bias",
        json={
            "name": "Cross",
            "kind": "cross_check",
            "judge_model": "tiny-target:1b",
            "source_id": wrong_run,
            "criterion": "correctness",
        },
    )
    assert r.status_code == 201, r.text
    res = c.get(f"/api/runs/{r.json()['id']}/config")
    assert res.status_code == 409 and res.json()["error"]["code"] == "not_duplicable"

"""Judge Reliability Lab over the API: blind labeling, unblinded tracking, metrics, re-checks."""

import json

import pytest

from tests.conftest import wait_for_run

SECRET = "JUDGE-RATIONALE-SECRET"
MATH = ("hexagon", "15%", "train", "square root")  # the judge fails these 4 of 10 QA prompts


def _judge(msg: str):
    from app.evaluation.judge import REPAIR

    verdict = "fail" if any(w in msg for w in MATH) else "pass"
    if "CPU" in msg or msg == REPAIR:
        return "not json"  # the CPU item -> indeterminate, even after the repair prompt
    return {"rationale": f"{SECRET} {verdict}", "verdict": verdict, "confidence": 0.8}


@pytest.fixture
def judged(logged_in, fake):
    """One completed run: 10 QA cases judged on correctness. Judge: 4 fail, 5 pass, 1 indeterminate."""
    fake.judge_rule = _judge
    c = logged_in
    vid = next(d for d in c.post("/api/datasets/samples").json() if "Question" in d["name"])["latest"]["id"]
    run = c.post(
        "/api/evaluations",
        json={
            "name": "QA",
            "target_model": "tiny-target:1b",
            "judge_model": "tiny-judge:1b",
            "dataset_version_id": vid,
            "criteria": ["correctness"],
            "execution": {"max_retries": 0, "timeout_s": 10},
        },
    ).json()
    wait_for_run(c, run["id"], {"completed"})
    return c, run["id"]


def _label_all(c, rule):
    """Label every queued item with rule(prompt) -> verdict. Returns the submit responses."""
    out = []
    while (item := c.get("/api/reliability/queue").json()["item"]) is not None:
        r = c.post(
            "/api/reliability/annotations",
            json={
                "test_case_id": item["test_case_id"],
                "criterion": item["criterion"]["id"],
                "verdict": rule(item["prompt"]),
            },
        )
        assert r.status_code == 201, r.text
        out.append(r.json())
    return out


def test_queue_never_shows_the_judge(judged):
    c, _ = judged
    q = c.get("/api/reliability/queue").json()
    assert q["remaining"] == 10 and q["labeled"] == 0 and q["total"] == 10
    item = q["item"]
    assert set(item) == {
        "test_case_id",
        "criterion",
        "run_id",
        "run_label",
        "case_idx",
        "prompt",
        "expected",
        "context",
        "response",
        "is_recheck",
    }
    blob = json.dumps(q)
    assert SECRET not in blob and "confidence" not in blob and "verdict" not in blob


def test_queue_order_is_shuffled_not_run_order(judged):
    c, _ = judged
    seen = []
    for _ in range(10):
        item = c.get("/api/reliability/queue").json()["item"]
        seen.append(item["case_idx"])
        c.post(
            "/api/reliability/annotations",
            json={"test_case_id": item["test_case_id"], "criterion": "correctness", "verdict": "pass"},
        )
    assert sorted(seen) == list(range(10)) and seen != list(range(10))


def test_submit_reveals_judge_only_after_the_label_is_stored(judged):
    c, _ = judged
    item = c.get("/api/reliability/queue").json()["item"]
    body = {
        "test_case_id": item["test_case_id"],
        "criterion": "correctness",
        "verdict": "fail",
        "notes": " wrong unit ",
    }
    r = c.post("/api/reliability/annotations", json=body).json()
    assert r["annotation"]["verdict"] == "fail" and r["annotation"]["blinded"] is True
    assert r["annotation"]["notes"] == "wrong unit"
    assert r["judge"]["verdict"] in ("pass", "fail", "indeterminate")
    assert r["agreed"] == (
        r["judge"]["verdict"] == "fail" if r["judge"]["verdict"] != "indeterminate" else None
    )
    # Can't label the same item twice; edit instead.
    assert c.post("/api/reliability/annotations", json=body).status_code == 409
    assert c.get("/api/reliability/queue").json()["remaining"] == 9


def test_rejects_anything_but_a_human_verdict(judged):
    c, _ = judged
    item = c.get("/api/reliability/queue").json()["item"]
    for bad in ("indeterminate", "", "PASS", None):
        r = c.post(
            "/api/reliability/annotations",
            json={"test_case_id": item["test_case_id"], "criterion": "correctness", "verdict": bad},
        )
        assert r.status_code == 422


def test_metrics_from_blind_labels(judged):
    c, _ = judged

    # Human: fails the 4 math items + the sodium one; says pass otherwise; unsure about the ocean one.
    def human(prompt):
        if "ocean" in prompt:
            return "uncertain"
        return "fail" if any(w in prompt for w in MATH) or "sodium" in prompt else "pass"

    _label_all(c, human)
    m = c.get("/api/reliability/metrics").json()
    assert m["scope"]["judge_model"] == "tiny-judge:1b" and m["positive_class"] == "fail"
    # 10 labeled: 1 uncertain (ocean), 1 judge-indeterminate (CPU), 8 usable.
    assert m["counts"] == {
        "labeled": 10,
        "human_uncertain": 1,
        "judge_undecided": 1,
        "unblinded_excluded": 0,
        "targeted_excluded": 0,
        "used": 8,
    }
    # tp: 4 math. fn: sodium (human fail, judge pass). tn: the other 3 passes.
    assert m["confusion"] == {"tp": 4, "fp": 0, "fn": 1, "tn": 3, "n": 8}
    assert m["metrics"]["false_pass_rate"]["value"] == pytest.approx(1 / 5)
    assert m["metrics"]["agreement"]["value"] == pytest.approx(7 / 8)
    assert m["judge_undecided"]["k"] == 1 and m["judge_undecided"]["n"] == 9
    assert m["evidence"]["state"] == "insufficient"
    assert m["self_judging"]["self"]["n"] == 0 and m["self_judging"]["other"]["n"] == 8
    assert m["calibration"]["available"] is False  # not requested

    cal = c.get("/api/reliability/metrics?confidence=self_reported").json()["calibration"]
    assert cal["n"] == 8 and cal["available"] is False and "at least 20" in cal["reason"]

    d = c.get("/api/reliability/disagreements").json()
    assert [x["kind"] for x in d] == ["false_pass"] and "sodium" in d[0]["prompt"]
    assert c.get("/api/reliability/disagreements?kind=false_fail").json() == []


def test_seeing_the_judge_first_marks_the_label_unblinded(judged):
    c, run_id = judged
    cases = c.get(f"/api/runs/{run_id}/cases").json()["items"]
    # Opening the case inspector shows the judge's verdict...
    c.get(f"/api/runs/{run_id}/cases/{cases[0]['id']}")
    # ...and so does "show judge first".
    shown = c.post(
        "/api/reliability/reveal", json={"test_case_id": cases[1]["id"], "criterion": "correctness"}
    ).json()
    assert SECRET in shown["rationale"]
    labels = {}
    for case in cases[:3]:
        r = c.post(
            "/api/reliability/annotations",
            json={"test_case_id": case["id"], "criterion": "correctness", "verdict": "pass"},
        ).json()
        labels[case["id"]] = r["annotation"]["blinded"]
    assert list(labels.values()) == [False, False, True]

    m = c.get("/api/reliability/metrics").json()
    usable = 3 - (1 if any("CPU" in x["prompt"] for x in cases[:3]) else 0)
    unblinded_usable = sum(1 for x in cases[:2] if "CPU" not in x["prompt"])
    assert m["counts"]["unblinded_excluded"] == unblinded_usable
    assert m["counts"]["used"] == usable - unblinded_usable
    m2 = c.get("/api/reliability/metrics?include_unblinded=true").json()
    assert m2["counts"]["used"] == usable and m2["include_unblinded"] is True

    detail = c.get(f"/api/runs/{run_id}/cases/{cases[2]['id']}").json()
    assert [h["verdict"] for h in detail["human_labels"]] == ["pass"]


def test_changing_a_label_after_seeing_the_judge_makes_it_unblinded(judged):
    c, _ = judged
    item = c.get("/api/reliability/queue").json()["item"]
    ann = c.post(
        "/api/reliability/annotations",
        json={"test_case_id": item["test_case_id"], "criterion": "correctness", "verdict": "pass"},
    ).json()["annotation"]
    same = c.patch(
        f"/api/reliability/annotations/{ann['id']}", json={"verdict": "pass", "notes": "typo fix"}
    ).json()
    assert same["blinded"] is True and same["notes"] == "typo fix"
    changed = c.patch(f"/api/reliability/annotations/{ann['id']}", json={"verdict": "fail"}).json()
    assert changed["blinded"] is False and changed["verdict"] == "fail"
    assert c.delete(f"/api/reliability/annotations/{ann['id']}").status_code == 204
    assert c.get("/api/reliability/queue").json()["remaining"] == 10


def test_blind_recheck_measures_consistency(judged):
    c, _ = judged
    _label_all(c, lambda p: "fail" if any(w in p for w in MATH) else "pass")
    r = c.post("/api/reliability/recheck", json={"n": 4}).json()
    assert r == {"created": 4, "available": 10}
    assert c.post("/api/reliability/recheck", json={"n": 50}).json()["created"] == 6  # the rest
    seen = 0
    while (item := c.get("/api/reliability/queue?mode=recheck").json()["item"]) is not None:
        assert item["is_recheck"] is True and "verdict" not in json.dumps(item)
        flip = seen == 0  # change my mind once
        first_math = any(w in item["prompt"] for w in MATH)
        verdict = ("pass" if first_math else "fail") if flip else ("fail" if first_math else "pass")
        res = c.post(
            "/api/reliability/annotations",
            json={"test_case_id": item["test_case_id"], "criterion": "correctness", "verdict": verdict},
        ).json()
        assert res["annotation"]["is_recheck"] is True and res["first_label"]["verdict"] in ("pass", "fail")
        seen += 1
    assert seen == 10
    # Undoing a re-check puts it back in the re-check queue.
    last = c.get("/api/reliability/consistency").json()
    assert last["pending"] == 0
    cons = c.get("/api/reliability/consistency").json()
    assert cons["n"] == 10 and cons["agreement"]["k"] == 9 and len(cons["changed"]) == 1
    assert cons["pending"] == 0 and cons["enough"] is True
    # Re-labels never count as extra labels in the judge metrics.
    assert c.get("/api/reliability/metrics").json()["counts"]["labeled"] == 10


def test_scopes_and_workspace_isolation(judged):
    c, _ = judged
    item = c.get("/api/reliability/queue").json()["item"]
    s = c.get("/api/reliability/scopes").json()
    assert s[0]["judge_model"] == "tiny-judge:1b" and s[0]["judged"] == 10 and s[0]["labeled"] == 0
    assert s[0]["criteria"][0]["id"] == "correctness"

    c.post("/api/auth/logout")
    c.post(
        "/api/auth/signup",
        json={"email": "eve@example.com", "display_name": "Eve", "password": "another-pass-77"},
    )
    assert c.get("/api/reliability/queue").json() == {
        "item": None,
        "remaining": 0,
        "labeled": 0,
        "total": 0,
        "strategy": "random",
    }
    r = c.post(
        "/api/reliability/annotations",
        json={"test_case_id": item["test_case_id"], "criterion": "correctness", "verdict": "pass"},
    )
    assert r.status_code == 404
    assert (
        c.post(
            "/api/reliability/reveal", json={"test_case_id": item["test_case_id"], "criterion": "correctness"}
        ).status_code
        == 404
    )
    assert c.get("/api/reliability/metrics").status_code == 404


def test_undoing_a_recheck_requeues_it(judged):
    c, _ = judged
    _label_all(c, lambda p: "pass")
    c.post("/api/reliability/recheck", json={"n": 1})
    item = c.get("/api/reliability/queue?mode=recheck").json()["item"]
    res = c.post(
        "/api/reliability/annotations",
        json={"test_case_id": item["test_case_id"], "criterion": "correctness", "verdict": "fail"},
    ).json()
    assert c.get("/api/reliability/queue?mode=recheck").json()["remaining"] == 0
    assert c.delete(f"/api/reliability/annotations/{res['annotation']['id']}").status_code == 204
    again = c.get("/api/reliability/queue?mode=recheck").json()
    assert again["remaining"] == 1 and again["item"]["test_case_id"] == item["test_case_id"]

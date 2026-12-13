"""Quality gates for CI: thresholds, evidence, and a significance-tested regression check."""

from tests.conftest import wait_for_run

T, J = "tiny-target:1b", "tiny-judge:1b"


def _eval(c, name: str) -> str:
    vid = next(d for d in c.post("/api/datasets/samples").json() if "Question" in d["name"])["latest"]["id"]
    r = c.post(
        "/api/evaluations",
        json={
            "name": name,
            "target_model": T,
            "judge_model": J,
            "dataset_version_id": vid,
            "criteria": ["correctness"],
            "execution": {"max_retries": 0, "timeout_s": 10, "max_cases": 20},
        },
    )
    assert r.status_code == 201, r.text
    run_id = r.json()["id"]
    wait_for_run(c, run_id, {"completed"})
    return run_id


def test_threshold_baseline_and_regression(logged_in, fake):
    c = logged_in
    fake.judge_rule = lambda msg: {"rationale": "ok", "verdict": "pass", "confidence": 0.9}
    good = _eval(c, "Good")
    g = c.get(f"/api/runs/{good}/gate", params={"min_pass_rate": 0.9}).json()
    assert g["passed"] and g["baseline"] is None
    assert {x["id"]: x["status"] for x in g["checks"]}["regression"] == "skip"

    # Mark it as the baseline. The next run on the same dataset/criteria/judge is compared to it.
    assert c.put(f"/api/runs/{good}/baseline", json={"is_baseline": True}).json()["is_baseline"] is True
    assert c.get(f"/api/runs/{good}").json()["is_baseline"] is True

    fake.judge_rule = lambda msg: {"rationale": "no", "verdict": "fail", "confidence": 0.9}
    bad = _eval(c, "Bad")
    g = c.get(f"/api/runs/{bad}/gate", params={"min_pass_rate": 0.9}).json()
    checks = {x["id"]: x for x in g["checks"]}
    assert not g["passed"] and g["baseline"]["id"] == good
    assert checks["threshold"]["status"] == "fail"
    reg = checks["regression"]
    assert reg["status"] == "fail" and reg["before"] == 1.0 and reg["after"] == 0.0 and reg["p"] < 0.05

    # Too few cases for the gate's evidence rule.
    g = c.get(f"/api/runs/{good}/gate", params={"min_cases": 1000}).json()
    assert not g["passed"] and {x["id"]: x["status"] for x in g["checks"]}["evidence"] == "fail"


def test_small_drop_is_only_a_warning(logged_in, fake):
    c = logged_in
    fake.judge_rule = lambda msg: {"rationale": "ok", "verdict": "pass", "confidence": 0.9}
    base = _eval(c, "Base")
    c.put(f"/api/runs/{base}/baseline", json={"is_baseline": True})
    # One question flips to fail: a drop beyond 5%, but nowhere near significant.
    flipped = {"done": False}

    def one_fail(msg):
        if not flipped["done"]:
            flipped["done"] = True
            return {"rationale": "no", "verdict": "fail", "confidence": 0.9}
        return {"rationale": "ok", "verdict": "pass", "confidence": 0.9}

    fake.judge_rule = one_fail
    new = _eval(c, "New")
    g = c.get(f"/api/runs/{new}/gate", params={"baseline_run_id": base}).json()
    reg = {x["id"]: x for x in g["checks"]}["regression"]
    assert reg["status"] == "warn" and reg["lost"] == 1 and g["passed"] is True


def test_gate_needs_a_finished_evaluation(logged_in):
    assert logged_in.get("/api/runs/nope/gate").status_code == 404
    assert logged_in.put("/api/runs/nope/baseline", json={"is_baseline": True}).status_code == 404

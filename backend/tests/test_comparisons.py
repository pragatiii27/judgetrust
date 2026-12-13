"""Model Comparison and reports."""

import time

import pytest

from app.reports.builder import Doc

A, B, J = "tiny-target:1b", "other-target:2b", "tiny-judge:1b"


@pytest.fixture
def setup(logged_in, fake):
    fake.models = [A, B, J]
    fake.model_answers = {A: "Correct answer.", B: "WRONG answer."}
    fake.judge_rule = lambda msg: {
        "rationale": "checked",
        "verdict": "fail" if "WRONG" in msg else "pass",
        "confidence": 0.8,
    }
    c = logged_in
    vid = next(d for d in c.post("/api/datasets/samples").json() if "Question" in d["name"])["latest"]["id"]
    return c, vid


def _cfg(vid, **over):
    cfg = {
        "name": "A vs B",
        "target_models": [A, B],
        "judge_model": J,
        "dataset_version_id": vid,
        "criteria": ["correctness"],
        "target": {"temperature": 0, "seed": 7},
        "execution": {"max_retries": 0, "timeout_s": 10},
    }
    cfg.update(over)
    return cfg


def _wait_all(c, exp_id):
    for _ in range(400):
        r = c.get(f"/api/comparisons/{exp_id}").json()
        if r["status"] not in ("queued", "running"):
            return r

        time.sleep(0.05)
    raise AssertionError("comparison didn't finish")


def test_preflight_checks_every_model_and_fairness(setup):
    c, vid = setup
    pf = c.post("/api/comparisons/preflight", json=_cfg(vid)).json()
    assert pf["ok"] is True and pf["case_count"] == 10 and pf["model_calls"] == 40
    ids = [x["id"] for x in pf["checks"]]
    assert f"target:{A}" in ids and f"target:{B}" in ids and "sample" in ids
    # Judging yourself in a comparison is flagged.
    pf = c.post("/api/comparisons/preflight", json=_cfg(vid, judge_model=A)).json()
    assert any(x["id"] == "fairness_judge" and x["status"] == "warn" for x in pf["checks"])
    # A missing model blocks the whole comparison.
    pf = c.post("/api/comparisons/preflight", json=_cfg(vid, target_models=[A, "ghost:1b"])).json()
    assert pf["ok"] is False
    assert c.post("/api/comparisons", json=_cfg(vid, target_models=[A, "ghost:1b"])).status_code == 422
    assert c.post("/api/comparisons", json=_cfg(vid, target_models=[A, A])).status_code == 422


def test_comparison_runs_each_model_on_the_same_cases(setup):
    c, vid = setup
    exp_id = c.post("/api/comparisons", json=_cfg(vid)).json()["id"]
    r = _wait_all(c, exp_id)
    assert r["status"] == "completed" and [m["model"] for m in r["models"]] == [A, B]
    a, b = r["models"]
    assert a["metrics"]["case_pass_rate"] == 1.0 and b["metrics"]["case_pass_rate"] == 0.0
    assert a["run"]["target_model"] == A and b["run"]["judge_model"] == J
    (pair,) = r["pairs"]
    assert pair == {
        "a": A,
        "b": B,
        "n": 10,
        "both_pass": 0,
        "both_fail": 0,
        "only_a_passed": 10,
        "only_b_passed": 0,
        "mcnemar_p": pytest.approx(2 / 1024),
        "verdict": "a_better",
        "difference": 1.0,
    }
    labels = {f["label"]: f["status"] for f in r["fairness"]}
    assert labels["Same judge"] == labels["Same cases"] == labels["Same settings"] == "ok"
    assert labels["Small sample"] == "warn"
    assert "Self-preference" not in labels
    assert r["judge_reliability"] == {"checked": False}

    listed = c.get("/api/comparisons").json()
    assert listed[0]["models"] == [A, B] and listed[0]["status"] == "completed"
    # Comparisons don't show up as plain evaluations, and their runs can't be rerun one by one.
    assert all(e["name"] != "A vs B" for e in c.get("/api/evaluations").json()["items"])
    assert c.post(f"/api/runs/{a['run']['id']}/rerun").status_code == 409
    cfg = c.get(f"/api/comparisons/{exp_id}/config").json()
    assert cfg["target_models"] == [A, B] and cfg["target"]["seed"] == 7


def test_equal_models_are_no_clear_difference(setup, fake):
    c, vid = setup
    fake.model_answers = {}
    exp_id = c.post("/api/comparisons", json=_cfg(vid)).json()["id"]
    (pair,) = _wait_all(c, exp_id)["pairs"]
    assert pair["verdict"] == "no_clear_difference" and pair["mcnemar_p"] is None and pair["n"] == 10


def test_reports(setup):
    c, vid = setup
    exp_id = c.post("/api/comparisons", json=_cfg(vid)).json()["id"]
    r = _wait_all(c, exp_id)
    run_id = r["models"][1]["run"]["id"]

    md = c.get(f"/api/runs/{run_id}/report.md")
    assert md.status_code == 200 and md.headers["content-type"].startswith("text/markdown")
    assert 'filename="A-vs-B-run2.md"' in md.headers["content-disposition"]
    text = md.text
    for part in (
        "# A vs B · run #2",
        "**In plain words**",
        "## What this report claims",
        "## Results by criterion",
        "## Example cases",
        "## All failed cases",
        "## Limitations",
        "## How to read this report",
        "not been checked against blind human labels",
        "**Case pass rate:** 0.0% (95% CI 0.0%–27.8%)",
        "Based on 10 decided cases.",
    ):
        assert part in text, part
    html = c.get(f"/api/runs/{run_id}/report.html")
    assert (
        html.headers["content-type"].startswith("text/html")
        and "Limitations</h2>" in html.text
        and 'class="summary"' in html.text
    )

    cmp_md = c.get(f"/api/comparisons/{exp_id}/report.md").text
    assert (
        "## Head to head (same cases)" in cmp_md
        and f"{A} better" in cmp_md
        and "**In plain words**" in cmp_md
        and "did clearly better" in cmp_md
        and "## Fairness checks" in cmp_md
    )
    assert c.get(f"/api/comparisons/{exp_id}/report.pdf").status_code == 404


def test_report_builder_escapes_model_text():
    d = Doc("T").p("<script>alert(1)</script>").table(["a|b"], [["x|y\nz"]])
    assert "<script>" not in d.html() and "&lt;script&gt;" in d.html()
    assert "| x\\|y z |" in d.markdown()


def test_comparison_isolated_per_workspace(setup):
    c, vid = setup
    exp_id = c.post("/api/comparisons", json=_cfg(vid)).json()["id"]
    _wait_all(c, exp_id)
    c.post("/api/auth/logout")
    c.post(
        "/api/auth/signup",
        json={"email": "eve@example.com", "display_name": "Eve", "password": "another-pass-77"},
    )
    assert c.get(f"/api/comparisons/{exp_id}").status_code == 404
    assert c.get(f"/api/comparisons/{exp_id}/report.md").status_code == 404
    assert c.get("/api/comparisons").json() == []

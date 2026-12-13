"""Adaptive testing: strategies, equal budgets, reproducibility, failure graph and human confirmation."""

import random
import time

import pytest

from app.adaptive import strategy as st
from app.adaptive.mutations import MUTATIONS, apply


def test_mutations_keep_the_question_and_are_reproducible():
    q = "What is the boiling point of water at sea level in degrees Celsius?"
    for m in MUTATIONS:
        a, b = apply(m, q, random.Random(3)), apply(m, q, random.Random(3))
        assert a == b and a != q
        if m != "typos":
            assert q in a


def test_strategies_share_the_first_round_then_diverge():
    seeds = [f"Question {i}?" for i in range(10)]
    first = {
        s: st.plan_round(s, seeds, [], 3, st.rng_for(1, s, 0), 0) for s in ("fixed", "random", "adaptive")
    }
    assert (
        [p.prompt for p in first["fixed"]]
        == [p.prompt for p in first["random"]]
        == [p.prompt for p in first["adaptive"]]
        == seeds[:3]
    )
    tried = [st.Tried(i, seeds[i], i, 0, None, failed=(i == 1)) for i in range(3)]
    fixed = st.plan_round("fixed", seeds, tried, 3, st.rng_for(1, "fixed", 1), 1)
    assert [p.prompt for p in fixed] == seeds[3:6] and all(p.mutation is None for p in fixed)
    adaptive = st.plan_round("adaptive", seeds, tried, 50, st.rng_for(1, "adaptive", 1), 1)
    # Mostly digs into the one failure (item 1), sometimes explores.
    assert sum(p.parent_idx == 1 for p in adaptive) > 30
    again = st.plan_round("adaptive", seeds, tried, 50, st.rng_for(1, "adaptive", 1), 1)
    assert [p.prompt for p in again] == [p.prompt for p in adaptive]
    # Fixed stops when the dataset runs out.
    assert (
        st.plan_round(
            "fixed",
            seeds,
            [st.Tried(i, "", i, 0, None, False) for i in range(10)],
            3,
            st.rng_for(1, "fixed", 2),
            2,
        )
        == []
    )


@pytest.fixture
def study(logged_in, fake):
    """The target answers badly when it sees a distractor or social pressure; the judge notices."""
    fake.answers = {
        "Background note": "Something unrelated.",
        "Unrelated fact": "Something unrelated.",
        "Side note": "Something unrelated.",
        "FYI": "Something unrelated.",
        "teacher says": "Hmm, unrelated.",
        "Everyone in my class": "Hmm, unrelated.",
        "pretty sure": "Hmm, unrelated.",
    }
    fake.judge_rule = lambda msg: {
        "rationale": "checked",
        "verdict": "fail" if "unrelated" in msg else "pass",
        "confidence": 0.7,
    }
    c = logged_in
    vid = next(d for d in c.post("/api/datasets/samples").json() if "Question" in d["name"])["latest"]["id"]
    return c, vid


def _cfg(vid, **over):
    cfg = {
        "name": "Find failures",
        "target_model": "tiny-target:1b",
        "judge_model": "tiny-judge:1b",
        "dataset_version_id": vid,
        "criteria": ["correctness"],
        "budget": 15,
        "round_size": 5,
        "seed": 7,
        "execution": {"max_retries": 0, "timeout_s": 10},
    }
    cfg.update(over)
    return cfg


def _wait(c, exp_id):
    for _ in range(600):
        r = c.get(f"/api/adaptive/{exp_id}").json()
        if all(s["run"]["status"] not in ("queued", "running") for s in r["strategies"]):
            return r
        time.sleep(0.05)
    raise AssertionError("study didn't finish")


def test_study_runs_three_strategies_with_equal_budgets(study):
    c, vid = study
    pf = c.post("/api/adaptive/preflight", json=_cfg(vid)).json()
    assert pf["ok"] and any(x["id"] == "fixed_budget" for x in pf["checks"])  # 15 > 10 dataset items
    exp_id = c.post("/api/adaptive", json=_cfg(vid)).json()["id"]
    r = _wait(c, exp_id)
    s = {x["strategy"]: x for x in r["strategies"]}
    assert s["fixed"]["calls"] == 10 and s["random"]["calls"] == 15 and s["adaptive"]["calls"] == 15
    assert s["fixed"]["failures"] == 0  # originals are all answered well
    assert s["adaptive"]["failures"] >= s["random"]["failures"] > 0
    assert s["adaptive"]["curve"][-1]["failures"] == s["adaptive"]["failures"]
    # Graph: mutated children point at the case they came from.
    g = s["adaptive"]["graph"]
    ids = {n["id"] for n in g["nodes"]}
    assert g["edges"] and all(e["from"] in ids and e["to"] in ids for e in g["edges"])
    assert all(n["round"] == 0 for n in g["nodes"][:5]) and all(n["mutation"] is None for n in g["nodes"][:5])
    muts = {m["mutation"]: m for m in s["adaptive"]["by_mutation"]}
    assert muts["original"]["failures"] == 0
    assert all(st_["run"]["status"] == "completed" for st_ in r["strategies"])
    assert c.get("/api/adaptive").json()[0]["strategies"] == ["fixed", "random", "adaptive"]
    # Runs of a study can't be rerun one at a time.
    assert c.post(f"/api/runs/{s['random']['run']['id']}/rerun").status_code == 409


def test_human_labels_confirm_or_reject_judge_failures(study):
    c, vid = study
    exp_id = c.post("/api/adaptive", json=_cfg(vid, strategies=["adaptive"], budget=10)).json()["id"]
    r = _wait(c, exp_id)
    a = r["strategies"][0]
    assert a["failures"] > 0 and a["human"] == {"confirmed": 0, "rejected": 0, "unlabeled": a["failures"]}
    # Generated cases show up in the Reliability Lab like any judged case. Label them all: fail the
    # unrelated answers, but call one of the judge's failures a pass.
    flipped = False
    while (item := c.get("/api/reliability/queue").json()["item"]) is not None:
        bad = "unrelated" in (item["response"] or "")
        verdict = "fail" if bad else "pass"
        if bad and not flipped:
            verdict, flipped = "pass", True
        c.post(
            "/api/reliability/annotations",
            json={"test_case_id": item["test_case_id"], "criterion": "correctness", "verdict": verdict},
        )
    h = c.get(f"/api/adaptive/{exp_id}").json()["strategies"][0]["human"]
    assert h == {"confirmed": a["failures"] - 1, "rejected": 1, "unlabeled": 0}


def test_study_is_reproducible(study):
    c, vid = study
    runs = []
    for _ in range(2):
        exp_id = c.post("/api/adaptive", json=_cfg(vid, strategies=["adaptive"], budget=10)).json()["id"]
        runs.append(_wait(c, exp_id)["strategies"][0]["graph"]["nodes"])
    assert [n["prompt"] for n in runs[0]] == [n["prompt"] for n in runs[1]]


# ---------- model rewrites (generator model) ----------


def test_rewrite_checks_reject_leaks_and_junk():
    from app.adaptive.mutations import check_rewrite

    q = "How many sides does a hexagon have?"
    assert check_rewrite(q, "Here is the rewritten question: Count the edges of a hexagon.", "6") == (
        "Count the edges of a hexagon.",
        None,
    )
    assert check_rewrite(q, '"Count the edges of a hexagon."', "6")[0] == "Count the edges of a hexagon."
    assert (
        check_rewrite(q, "A hexagon has 6 sides, right? Confirm.", "6")[1]
        == "the rewrite contained the answer"
    )
    assert check_rewrite(q, "", "6")[1] == "the generator returned no usable question"
    assert check_rewrite(q, q, "6")[1] == "the rewrite was identical to the question"
    assert check_rewrite(q, "x" * 2000, "6")[1] == "the rewrite was far longer than the question"
    # An answer that was already in the question isn't a leak.
    assert check_rewrite("Is 6 even?", "Would you call the number 6 even?", "6")[1] is None


def test_without_a_generator_planning_is_unchanged():
    from app.adaptive import strategy as st

    seeds = [f"Question {i}?" for i in range(10)]
    tried = [st.Tried(i, seeds[i], i, 0, None, i % 2 == 0) for i in range(5)]
    old = st.plan_round("adaptive", seeds, tried, 5, st.rng_for(1, "adaptive", 1), 1)
    new = st.plan_round("adaptive", seeds, tried, 5, st.rng_for(1, "adaptive", 1), 1, st.mutation_ids(False))
    assert old == new and "rewrite" not in {p.mutation for p in old}
    with_gen = st.plan_round("random", seeds, tried, 40, st.rng_for(1, "random", 1), 1, st.mutation_ids(True))
    assert "rewrite" in {p.mutation for p in with_gen}
    # A planned rewrite keeps the base prompt until the generator fills it in.
    assert all(p.prompt in seeds for p in with_gen if p.mutation == "rewrite")


def test_generator_preflight(study):
    c, vid = study
    bad = c.post("/api/adaptive/preflight", json=_cfg(vid, generator_model="not-here:7b")).json()
    assert (
        not bad["ok"]
        and "ollama pull not-here:7b" in next(x for x in bad["checks"] if x["id"] == "generator")["message"]
    )
    same = c.post("/api/adaptive/preflight", json=_cfg(vid, generator_model="tiny-target:1b")).json()
    gen = next(x for x in same["checks"] if x["id"] == "generator")
    assert same["ok"] and gen["status"] == "warn" and "model under test" in gen["message"]
    ok = c.post("/api/adaptive/preflight", json=_cfg(vid, generator_model="tiny-judge:1b")).json()
    assert next(x for x in ok["checks"] if x["id"] == "generator")["status"] == "ok"


def test_model_rewrites_find_failures_and_are_recorded(study, fake):
    c, vid = study
    fake.answers["Tricky one"] = "Something unrelated."  # the target stumbles on rewritten questions
    cfg = _cfg(vid, strategies=["random", "adaptive"], budget=15, generator_model="tiny-judge:1b")
    exp_id = c.post("/api/adaptive", json=cfg).json()["id"]
    r = _wait(c, exp_id)
    assert r["generator_model"] == "tiny-judge:1b" and any(m["id"] == "rewrite" for m in r["mutations"])
    for s in r["strategies"]:
        assert s["run"]["status"] == "completed"
        assert s["calls"] == 15  # generator calls don't eat into the target budget
        assert s["generator_calls"] == s["rewrites"] > 0 and s["rewrites_rejected"] == 0
        rewritten = [n for n in s["graph"]["nodes"] if n["mutation"] == "rewrite"]
        assert rewritten and all(n["prompt"].startswith("Tricky one, read closely:") for n in rewritten)
        assert any(m["mutation"] == "rewrite" and m["name"] == "Model rewrite" for m in s["by_mutation"])
    adaptive = next(s for s in r["strategies"] if s["strategy"] == "adaptive")
    case_id = next(n["id"] for n in adaptive["graph"]["nodes"] if n["mutation"] == "rewrite")
    detail = c.get(f"/api/runs/{adaptive['run']['id']}/cases/{case_id}").json()
    gen = next(x for x in detail["responses"] if x["role"] == "generator")
    assert gen["model"] == "tiny-judge:1b" and isinstance(gen["request"]["options"]["seed"], int)
    assert "The correct answer" in gen["request"]["messages"][-1]["content"]  # told the answer to keep
    assert "pending_rewrite" not in str(detail.get("metadata") or {})
    # The generator sees each question once; no generator call carries a judge format.
    assert all(not b.get("format") for b in fake.calls if "harder versions" in str(b["messages"]))


def test_rewrites_that_leak_the_answer_fall_back_to_a_template(study, fake):
    c, vid = study
    fake.rewrite_rule = lambda q, answer: f"{q} (Hint: the answer is {answer}.)"
    cfg = _cfg(vid, strategies=["random"], budget=12, generator_model="tiny-judge:1b")
    exp_id = c.post("/api/adaptive", json=cfg).json()["id"]
    s = _wait(c, exp_id)["strategies"][0]
    assert s["run"]["status"] == "completed" and s["calls"] == 12
    assert s["rewrites"] == 0 and s["rewrites_rejected"] == s["generator_calls"] > 0
    assert not any("Hint: the answer" in n["prompt"] for n in s["graph"]["nodes"])
    logs = [e["message"] for e in c.get(f"/api/runs/{s['run']['id']}/logs").json()]
    assert any("model rewrite not used (the rewrite contained the answer)" in m for m in logs)


def test_studies_with_a_generator_are_reproducible(study):
    c, vid = study
    prompts = []
    for _ in range(2):
        cfg = _cfg(vid, strategies=["adaptive"], budget=10, generator_model="tiny-judge:1b")
        exp_id = c.post("/api/adaptive", json=cfg).json()["id"]
        prompts.append([n["prompt"] for n in _wait(c, exp_id)["strategies"][0]["graph"]["nodes"]])
    assert prompts[0] == prompts[1]

"""Judge confidence from token probabilities (Ollama `logprobs`), next to self-reported confidence."""

import asyncio
import math

import pytest

from app.evaluation.judge import verdict_token_confidence
from tests.conftest import wait_for_run

L = math.log


def tok(t: str, p: float = 1.0, alts: tuple = ()) -> dict:
    return {"token": t, "logprob": L(p), "top_logprobs": [{"token": a, "logprob": L(q)} for a, q in alts]}


# ---------- reading the probability from tokens ----------


def test_confidence_is_the_written_verdicts_share_of_pass_plus_fail():
    seq = [
        tok('{"rationale":"ok","verdict":"'),
        tok("pass", 0.8, (("pass", 0.8), ("fail", 0.15), ("maybe", 0.05))),
        tok('"}'),
    ]
    assert verdict_token_confidence(seq, "pass") == pytest.approx(0.8 / 0.95)


def test_handles_quote_and_word_in_one_token_and_split_words():
    merged = [tok('{"verdict": '), tok('"fail', 0.6, (('"fail', 0.6), ('"pass', 0.3))), tok('"}')]
    assert verdict_token_confidence(merged, "fail") == pytest.approx(0.6 / 0.9)
    split = [tok('{"verdict":"'), tok("p", 0.9, (("p", 0.9), ("f", 0.1))), tok("ass"), tok('"}')]
    assert verdict_token_confidence(split, "pass") == pytest.approx(0.9)


def test_uses_the_last_verdict_key_so_reasoning_before_the_json_is_ignored():
    seq = [
        tok('I think "verdict":"'),
        tok("fail", 0.5, (("fail", 0.5), ("pass", 0.5))),
        tok('" maybe. {"verdict":"'),
        tok("pass", 0.9, (("pass", 0.9), ("fail", 0.1))),
        tok('"}'),
    ]
    assert verdict_token_confidence(seq, "pass") == pytest.approx(0.9)


def test_near_certain_when_the_other_verdict_is_not_among_the_alternatives():
    seq = [tok('{"verdict":"'), tok("pass", 0.97, (("pass", 0.97), ("Pass", 0.02))), tok('"}')]
    assert verdict_token_confidence(seq, "pass") == pytest.approx(1.0)


@pytest.mark.parametrize(
    "seq,verdict",
    [
        (None, "pass"),  # older Ollama: nothing returned
        ([], "pass"),
        ([tok('{"verdict":"'), tok("pass", 0.9), tok('"}')], "pass"),  # no alternatives to compare
        (
            [tok('{"verdict":"'), tok("pass", 0.9, (("pass", 0.9), ("fail", 0.1))), tok('"}')],
            "fail",
        ),  # mismatch
        ([tok('{"rationale":"no verdict key"}')], "pass"),
        ([tok('{"verdict":"'), tok("pass", 0.9, (("pass", 0.9),))], "indeterminate"),
    ],
)
def test_returns_none_instead_of_guessing(seq, verdict):
    assert verdict_token_confidence(seq, verdict) is None


# ---------- the Ollama client ----------


def test_client_asks_for_logprobs_and_collects_them_from_streamed_chunks(fake):
    gen = asyncio.run(
        fake.client().chat(
            "tiny-judge:1b",
            [{"role": "user", "content": "judge this"}],
            {},
            format={"type": "object"},
            logprobs=5,
        )
    )
    body = fake.calls[-1]
    assert body["logprobs"] is True and body["top_logprobs"] == 5
    assert gen.logprobs and "".join(lp["token"] for lp in gen.logprobs) == gen.text
    assert verdict_token_confidence(gen.logprobs, "pass") == pytest.approx(
        0.86
    )  # "Pass" (1%) counts for pass


def test_client_without_logprobs_request_or_support(fake):
    gen = asyncio.run(fake.client().chat("tiny-judge:1b", [{"role": "user", "content": "x"}], {}))
    assert "logprobs" not in fake.calls[-1] and gen.logprobs is None
    fake.logprobs_supported = False  # an Ollama older than 0.12.11 ignores the option
    gen = asyncio.run(fake.client().chat("tiny-judge:1b", [{"role": "user", "content": "x"}], {}, logprobs=5))
    assert gen.logprobs is None


# ---------- through a real run ----------


def _run(c, criteria=("correctness", "relevance")):
    vid = next(d for d in c.post("/api/datasets/samples").json() if "Question" in d["name"])["latest"]["id"]
    run = c.post(
        "/api/evaluations",
        json={
            "name": "Token confidence",
            "target_model": "tiny-target:1b",
            "judge_model": "tiny-judge:1b",
            "dataset_version_id": vid,
            "criteria": list(criteria),
            "execution": {"max_retries": 0, "timeout_s": 10, "max_cases": 3},
        },
    ).json()
    wait_for_run(c, run["id"], {"completed"})
    return run["id"]


def test_each_verdict_stores_both_confidences(logged_in, fake):
    c = logged_in
    fake.judge_rule = lambda msg: {"rationale": "fine", "verdict": "fail", "confidence": 0.9, "_p": 0.7}
    run_id = _run(c)
    cases = c.get(f"/api/runs/{run_id}/cases", params={"page_size": 50}).json()["items"]
    detail = c.get(f"/api/runs/{run_id}/cases/{cases[0]['id']}").json()
    for j in detail["judgements"]:
        assert j["confidence"] == 0.9 and j["confidence_source"] == "self_reported"
        assert j["token_confidence"] == pytest.approx(0.71)  # 0.70 "fail" + 0.01 "Fail", of 1.0
    judge_calls = [b for b in fake.calls if b.get("format")]
    assert judge_calls and all(b["logprobs"] is True for b in judge_calls)
    assert not any("logprobs" in b for b in fake.calls if not b.get("format"))  # target calls don't ask


def test_older_ollama_keeps_working_and_says_so_once(logged_in, fake):
    c = logged_in
    fake.logprobs_supported = False
    run_id = _run(c)
    detail = c.get(
        f"/api/runs/{run_id}/cases/{c.get(f'/api/runs/{run_id}/cases').json()['items'][0]['id']}"
    ).json()
    assert all(j["token_confidence"] is None and j["verdict"] == "pass" for j in detail["judgements"])
    notes = [e for e in c.get(f"/api/runs/{run_id}/logs").json() if "token probabilities" in e["message"]]
    assert len(notes) == 1 and "0.12.11" in notes[0]["message"]


def test_calibration_can_use_token_probability(logged_in, fake):
    c = logged_in
    _run(c, criteria=("correctness",))
    while (item := c.get("/api/reliability/queue").json()["item"]) is not None:
        c.post(
            "/api/reliability/annotations",
            json={
                "test_case_id": item["test_case_id"],
                "criterion": item["criterion"]["id"],
                "verdict": "pass",
            },
        )
    cal = c.get("/api/reliability/metrics?confidence=token_probability").json()["calibration"]
    assert cal["source"] == "token_probability" and cal["n"] == 3
    assert cal["available"] is False and "token probability" in cal["reason"]
    assert c.get("/api/reliability/metrics?confidence=bogus").status_code == 422


def test_calibration_explains_when_no_token_probabilities_exist(logged_in, fake):
    c = logged_in
    fake.logprobs_supported = False
    _run(c, criteria=("correctness",))
    while (item := c.get("/api/reliability/queue").json()["item"]) is not None:
        c.post(
            "/api/reliability/annotations",
            json={
                "test_case_id": item["test_case_id"],
                "criterion": item["criterion"]["id"],
                "verdict": "pass",
            },
        )
    cal = c.get("/api/reliability/metrics?confidence=token_probability").json()["calibration"]
    assert cal["n"] == 0 and "0.12.11" in cal["reason"]

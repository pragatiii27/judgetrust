"""Runs ONE real evaluation case against your local Ollama.
Picks the smallest non-reasoning model if you have one (fast on CPU); otherwise the smallest model,
with a big enough token budget for its hidden reasoning. Pin a model with JT_TEST_MODEL=name.
Skipped automatically when Ollama isn't running. Run explicitly with:  pytest -m ollama -s"""

import asyncio
import logging
import os
import time

import pytest
from fastapi.testclient import TestClient

from app.adapters.ollama import OllamaClient
from app.core.config import get_settings
from app.core.db import get_db
from app.main import create_app
from tests.conftest import USER

URL = os.environ.get("JT_OLLAMA_URL", "http://127.0.0.1:11434")


@pytest.mark.ollama
def test_one_real_case_end_to_end(settings, session_factory):
    real = OllamaClient(URL, timeout_s=3)
    status = asyncio.run(real.status())
    if not status.reachable or not status.models:
        pytest.skip(f"No usable Ollama at {URL}: {status.error or 'no models installed'}")
    by_size = sorted(status.models, key=lambda m: m.size_bytes or 1 << 60)
    thinks = {m.name: asyncio.run(real.model_info(m.name)).supports_thinking for m in by_size}
    model = os.environ.get("JT_TEST_MODEL") or next(
        (n for n, t in thinks.items() if t is not True), by_size[0].name
    )
    reasoning = thinks.get(model) is True or "qwen3" in model or "r1" in model
    budget = 2048 if reasoning else 256
    # Keep the console readable: no line per HTTP request.
    for name in ("httpx", "alembic", "judgetrust"):
        logging.getLogger(name).setLevel(logging.WARNING)
    print(f"\nInstalled: {', '.join(f'{n} (thinking={t})' for n, t in thinks.items())}")
    print(f"Using {model} as both target and judge, max output tokens {budget}.")
    if reasoning:
        print("It's a reasoning model, so it gets a big token budget. On CPU this can take 5-15 minutes.")
        print("Tip: `ollama pull qwen2.5:1.5b` gives a much faster smoke test.")
    print("On a CPU the first call also loads the model into RAM; this can take a few minutes.")

    app = create_app(settings, session_factory=session_factory, ollama=real)

    def _db():
        db = session_factory()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _db
    app.dependency_overrides[get_settings] = lambda: settings
    with TestClient(app) as c:
        c.post("/api/auth/signup", json=USER)
        vid = next(d for d in c.post("/api/datasets/samples").json() if "Question" in d["name"])["latest"][
            "id"
        ]
        run = c.post(
            "/api/evaluations",
            json={
                "name": "real smoke test",
                "target_model": model,
                "judge_model": model,
                "dataset_version_id": vid,
                "criteria": ["correctness"],
                "target": {"max_tokens": budget, "temperature": 0, "seed": 1},
                "judge": {"max_tokens": budget},
                "execution": {"max_cases": 1, "timeout_s": 1800},
            },
        )
        assert run.status_code == 201, run.text
        run_id = run.json()["id"]
        started, last, done = time.monotonic(), None, None
        while time.monotonic() - started < 3600:
            r = c.get(f"/api/runs/{run_id}").json()
            act = c.app.state.runner.activity
            line = f"{r['status']}: {act.operation if act else 'waiting'}"
            if line != last:
                print(f"  [{time.monotonic() - started:5.0f}s] {line}", flush=True)
                last = line
            if r["status"] in ("completed", "failed"):
                done = r
                break
            time.sleep(3)
        assert done is not None, "No result after 60 minutes."
        assert done["status"] == "completed", done.get("error")
        case = c.get(f"/api/runs/{done['id']}/cases").json()["items"][0]
        detail = c.get(f"/api/runs/{done['id']}/cases/{case['id']}").json()
        print("\nModel calls:")
        for r in detail["responses"]:
            print(
                f"  {r['role']:<12} think_sent={r['request'].get('think')!s:<5} "
                f"reasoning_chars={len(r['thinking'] or '')} answer_chars={len(r['text'] or '')} "
                f"out_tokens={r['output_tokens']} finish={r['done_reason']} {r['error'] or ''}"
            )
        for j in detail["judgements"]:
            tc = j.get("token_confidence")
            print(
                f"  judge {j['criterion']}: verdict={j['verdict']} self-reported={j['confidence']} "
                f"token-probability={'none (needs Ollama 0.12.11+)' if tc is None else f'{tc:.3f}'}"
            )
        for entry in c.get(f"/api/runs/{done['id']}/logs").json():
            if entry["level"] != "info" or "reason" in entry["message"] or "probabilit" in entry["message"]:
                print(f"  log [{entry['level']}] {entry['message']}")
        print(f"\nmodel={model} answer={detail['target_output']!r} verdict={case['verdict']}")
        if case["verdict"] == "error":
            print(f"case error: {case['error']}")
        assert case["verdict"] != "error", case["error"]
        assert detail["target_output"].strip()
        assert case["verdict"] in ("pass", "fail", "indeterminate")

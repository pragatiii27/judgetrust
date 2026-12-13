"""A test double that speaks Ollama's HTTP API. Used ONLY by automated tests (via httpx's ASGI
transport); it is not importable by the application and never runs in the app.

Behaviour is scriptable per test:
  - target answers: `answers` maps a prompt substring to a reply (default echoes a fixed sentence)
  - judge verdicts: decided by `judge_rule(user_message) -> dict | str`
  - failures: `fail_prompts` (HTTP 500 for prompts containing a substring), `offline` flag,
    `delay_s` per call (to test pause/cancel mid-run).
  - token probabilities: when a request asks for `logprobs`, the reply streams one token per chunk
    with log-probabilities, like Ollama 0.12.11+. The verdict word gets probability `verdict_p`
    (or the judge rule's "_p" key). `logprobs_supported=False` acts like an older Ollama."""

import asyncio
import json
import math
import re
from dataclasses import dataclass, field

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, StreamingResponse
from httpx import ASGITransport

from app.adapters.ollama import OllamaClient


@dataclass
class FakeOllama:
    models: list[str] = field(default_factory=lambda: ["tiny-target:1b", "tiny-judge:1b"])
    answers: dict[str, str] = field(default_factory=dict)
    # Per-model fixed answer (overrides `answers`), so comparisons can tell models apart.
    model_answers: dict[str, str] = field(default_factory=dict)
    judge_rule: object = None
    fail_prompts: list[str] = field(default_factory=list)
    offline: bool = False
    delay_s: float = 0.0
    # Reasoning models: they "think" (using `think_tokens` tokens) unless the request sends think=false.
    thinking_models: list[str] = field(default_factory=list)
    think_tokens: int = 100
    # Real-world quirks: Ollama not listing the capability, and builds that ignore think=false.
    hide_thinking_capability: bool = False
    always_think: list[str] = field(default_factory=list)
    calls: list[dict] = field(default_factory=list)
    unloaded: list[str] = field(default_factory=list)
    logprobs_supported: bool = True
    verdict_p: float = 0.85
    # Generator (adaptive "Model rewrite"): rewrite_rule(question, answer) -> rewritten text.
    rewrite_rule: object = None

    def app(self) -> FastAPI:
        api = FastAPI()
        fake = self

        @api.middleware("http")
        async def offline_mw(request: Request, call_next):
            if fake.offline:
                import httpx

                raise httpx.ConnectError("fake: connection refused")
            return await call_next(request)

        @api.get("/api/version")
        async def version():
            return {"version": "0.0.0-test"}

        @api.get("/api/tags")
        async def tags():
            return {
                "models": [
                    {
                        "name": m,
                        "digest": f"sha256:{m}",
                        "size": 1_000_000,
                        "details": {"family": "test", "parameter_size": "1B", "quantization_level": "Q4"},
                    }
                    for m in fake.models
                ]
            }

        @api.post("/api/show")
        async def show(body: dict):
            if body["model"] not in fake.models:
                return JSONResponse({"error": f"model '{body['model']}' not found"}, status_code=404)
            info = {
                "digest": f"sha256:{body['model']}",
                "details": {"family": "test", "parameter_size": "1B", "quantization_level": "Q4"},
                "model_info": {"test.context_length": 4096},
            }
            if body["model"] in fake.thinking_models and not fake.hide_thinking_capability:
                info["thinking"] = {"values": [True, False], "default": True}
            return info

        @api.post("/api/generate")
        async def generate(body: dict):
            if body.get("keep_alive") == 0:
                fake.unloaded.append(body["model"])
            return {"done": True}

        @api.post("/api/chat")
        async def chat(body: dict):
            fake.calls.append(body)
            if body["model"] not in fake.models:
                return JSONResponse(
                    {"error": f"model '{body['model']}' not found, try pulling it first"}, status_code=404
                )
            user = body["messages"][-1]["content"]
            if any(s in json.dumps(body["messages"]) for s in fake.fail_prompts):
                return JSONResponse({"error": "fake: llama runner process has terminated"}, status_code=500)
            if fake.delay_s:
                await asyncio.sleep(fake.delay_s)
            system = next((m["content"] for m in body["messages"] if m["role"] == "system"), "")
            if "harder versions of test questions" in system:  # generator call
                m = re.match(r"Question:\n(.*?)(?:\n\nThe correct answer[^:]*: (.*))?$", user, re.DOTALL)
                question, answer = (m.group(1), m.group(2)) if m else (user, None)
                text = (
                    fake.rewrite_rule(question, answer)
                    if fake.rewrite_rule
                    else f"Tricky one, read closely: {question}"
                )
            elif body.get("format"):  # judge call
                out = (
                    fake.judge_rule(user)
                    if fake.judge_rule
                    else {"rationale": "Looks right.", "verdict": "pass", "confidence": 0.9}
                )
                p_verdict = fake.verdict_p
                if isinstance(out, dict) and "_p" in out:
                    out = dict(out)
                    p_verdict = out.pop("_p")
                text = out if isinstance(out, str) else json.dumps(out)
            else:
                text = fake.model_answers.get(body["model"]) or next(
                    (a for k, a in fake.answers.items() if k in user), "This is the model's answer."
                )

            budget = (body.get("options") or {}).get("num_predict", 10_000)
            thinks = body["model"] in fake.always_think or (
                body["model"] in fake.thinking_models and body.get("think") is not False
            )
            thought = "Let me reason about this step by step. " if thinks else ""
            done_reason = "stop"
            if thinks and fake.think_tokens >= budget:
                text, done_reason = "", "length"  # ran out of tokens while still thinking

            def token_lps(tok: str) -> dict:
                """Ollama-shaped log-probabilities for one token."""
                word = tok.strip().lower()
                if word in ("pass", "fail"):
                    other = "fail" if word == "pass" else "pass"
                    rest = max(1e-6, 1 - p_verdict - 0.01)
                    tops = [(tok, p_verdict), (other, rest), ("Pass" if word == "pass" else "Fail", 0.01)]
                else:
                    tops = [(tok, 0.99)]
                return {
                    "token": tok,
                    "logprob": math.log(tops[0][1]),
                    "top_logprobs": [{"token": t, "logprob": math.log(q)} for t, q in tops],
                }

            # With logprobs: one token per chunk, like real Ollama. Otherwise two halves.
            with_lps = bool(body.get("logprobs") and fake.logprobs_supported and text)
            pieces = (
                re.findall(r"\w+|\s+|[^\w\s]", text)
                if with_lps
                else [text[: len(text) // 2], text[len(text) // 2 :]]
            )

            async def stream():
                if thought:
                    yield (
                        json.dumps(
                            {
                                "model": body["model"],
                                "message": {"role": "assistant", "content": "", "thinking": thought},
                                "done": False,
                            }
                        )
                        + "\n"
                    )
                for piece in pieces:
                    yield (
                        json.dumps(
                            {
                                "model": body["model"],
                                "message": {"role": "assistant", "content": piece},
                                **({"logprobs": [token_lps(piece)]} if with_lps else {}),
                                "done": False,
                            }
                        )
                        + "\n"
                    )
                yield (
                    json.dumps(
                        {
                            "model": body["model"],
                            "message": {"role": "assistant", "content": ""},
                            "done": True,
                            "done_reason": done_reason,
                            "total_duration": 120_000_000,
                            "load_duration": 10_000_000,
                            "prompt_eval_count": 20,
                            "eval_count": 10,
                            "eval_duration": 100_000_000,
                        }
                    )
                    + "\n"
                )

            return StreamingResponse(stream(), media_type="application/x-ndjson")

        return api

    def client(self) -> OllamaClient:
        return OllamaClient("http://fake-ollama", timeout_s=5, transport=ASGITransport(app=self.app()))

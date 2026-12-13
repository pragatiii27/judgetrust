"""Adapter parsing tests. The mock transport only feeds canned HTTP payloads
into the parser; it is never reachable from the application."""

import asyncio
import os

import httpx
import pytest

from app.adapters.base import GenerationError
from app.adapters.ollama import OllamaClient

TAGS = {
    "models": [
        {
            "name": "qwen2.5:3b",
            "digest": "abc123",
            "size": 1929912432,
            "modified_at": "2026-12-01T10:00:00Z",
            "details": {"family": "qwen2", "parameter_size": "3.1B", "quantization_level": "Q4_K_M"},
        },
        {"name": "llama3.2:1b", "digest": "def456", "size": 1321098329, "details": {}},
    ]
}


def _transport(handler):
    return httpx.MockTransport(handler)


def test_status_parses_tags_and_version():
    def handler(req: httpx.Request):
        if req.url.path == "/api/version":
            return httpx.Response(200, json={"version": "0.13.0"})
        return httpx.Response(200, json=TAGS)

    s = asyncio.run(OllamaClient("http://x", transport=_transport(handler)).status())
    assert s.reachable and s.version == "0.13.0"
    assert [m.name for m in s.models] == ["llama3.2:1b", "qwen2.5:3b"]
    q = s.models[1]
    assert q.parameter_size == "3.1B" and q.quantization == "Q4_K_M" and q.digest == "abc123"


def test_connect_timeout_counts_as_not_running():
    """Windows reports a closed port as a connect timeout; the user should still get the start hint."""

    def handler(r):
        raise httpx.ConnectTimeout("timed out", request=r)

    s = asyncio.run(OllamaClient("http://x", transport=_transport(handler)).status())
    assert not s.reachable and "ollama serve" in s.error
    with pytest.raises(GenerationError) as e:
        asyncio.run(OllamaClient("http://x", transport=_transport(handler)).model_info("m"))
    assert e.value.kind == "unavailable"


def test_status_connection_refused_is_reported_not_raised():
    # 5 s: on Windows a refused connection takes ~2 s to be reported.
    s = asyncio.run(OllamaClient("http://127.0.0.1:9", timeout_s=5).status())
    assert not s.reachable
    assert "ollama serve" in s.error
    assert s.models == []


def test_status_http_error():
    s = asyncio.run(OllamaClient("http://x", transport=_transport(lambda r: httpx.Response(500))).status())
    assert not s.reachable and "HTTP 500" in s.error


def test_models_status_endpoint_reports_unreachable(logged_in, fake):
    fake.offline = True
    r = logged_in.get("/api/models/status")
    assert r.status_code == 200
    assert r.json()["reachable"] is False


@pytest.mark.ollama
def test_real_ollama_if_available():
    url = os.environ.get("JT_OLLAMA_URL", "http://127.0.0.1:11434")
    s = asyncio.run(OllamaClient(url, timeout_s=3).status())
    if not s.reachable:
        pytest.skip(f"Ollama not reachable at {url}: {s.error}")
    assert s.version


def test_model_info_detects_thinking_support():
    def handler(req: httpx.Request):
        import json as _j

        model = _j.loads(req.content)["model"]
        body = {"details": {}, "model_info": {"x.context_length": 8192}}
        if model == "new-style":
            body["thinking"] = {"values": [True, False], "default": True}
        if model == "levels":
            body["thinking"] = {"values": ["low", "medium", "high"], "default": "medium"}
        if model == "no-think":
            body["thinking"] = {"values": [False], "default": False}
        if model == "old-style":
            body["capabilities"] = ["completion", "thinking"]
        return httpx.Response(200, json=body)

    client = OllamaClient("http://x", transport=_transport(handler))
    got = {
        m: asyncio.run(client.model_info(m)).supports_thinking
        for m in ("new-style", "levels", "no-think", "old-style", "plain")
    }
    assert got == {"new-style": True, "levels": True, "no-think": False, "old-style": True, "plain": None}


def test_chat_separates_thinking_from_answer():
    import json as _j

    def handler(req: httpx.Request):
        assert _j.loads(req.content)["think"] is True
        lines = [
            {"message": {"content": "", "thinking": "hmm "}, "done": False},
            {"message": {"content": "", "thinking": "ok"}, "done": False},
            {"message": {"content": "42"}, "done": False},
            {"message": {"content": ""}, "done": True, "done_reason": "length", "eval_count": 5},
        ]
        return httpx.Response(200, text="\n".join(_j.dumps(x) for x in lines))

    gen = asyncio.run(OllamaClient("http://x", transport=_transport(handler)).chat("m", [], {}, think=True))
    assert gen.text == "42" and gen.thinking == "hmm ok" and gen.hit_token_limit


# ---------- error handling in chat ----------


def _chat_with(handler, **kw):
    from app.adapters.base import GenerationError

    client = OllamaClient("http://x", transport=_transport(handler))
    try:
        return asyncio.run(
            client.chat(
                "m",
                [{"role": "user", "content": "hi"}],
                {},
                timeout_s=kw.get("timeout_s", 5),
                cancel=kw.get("cancel"),
            )
        )
    except GenerationError as e:
        return e


@pytest.mark.parametrize(
    "status,body,kind",
    [
        (404, '{"error": "model \\"m\\" not found, try pulling it first"}', "not_found"),
        (500, '{"error": "CUDA error: out of memory"}', "oom"),
        (500, '{"error": "llama runner process has terminated"}', "model_error"),
        (502, "Bad gateway", "model_error"),
    ],
)
def test_chat_http_errors_are_classified(status, body, kind):
    e = _chat_with(lambda req: httpx.Response(status, text=body))
    assert e.kind == kind and "Ollama error" in e.message


def test_chat_stream_problems_never_look_like_answers():
    import json as _j

    mid_error = "\n".join(
        _j.dumps(x) for x in [{"message": {"content": "par"}, "done": False}, {"error": "model crashed"}]
    )
    assert _chat_with(lambda r: httpx.Response(200, text=mid_error)).kind == "model_error"
    assert _chat_with(lambda r: httpx.Response(200, text="not json at all")).kind == "bad_response"
    unfinished = _j.dumps({"message": {"content": "half an answ"}, "done": False})
    e = _chat_with(lambda r: httpx.Response(200, text=unfinished))
    assert e.kind == "bad_response" and "before finishing" in e.message


def test_chat_connection_refused_is_unavailable():
    def handler(req):
        raise httpx.ConnectError("refused", request=req)

    assert _chat_with(handler).kind == "unavailable"


def test_chat_read_timeout():
    def handler(req):
        raise httpx.ReadTimeout("slow", request=req)

    e = _chat_with(handler, timeout_s=3)
    assert e.kind == "timeout" and "3 s" in e.message


def test_chat_cancel_stops_mid_stream():
    import json as _j

    cancel = asyncio.Event()
    cancel.set()
    lines = "\n".join(_j.dumps({"message": {"content": "x"}, "done": False}) for _ in range(5))
    assert _chat_with(lambda r: httpx.Response(200, text=lines), cancel=cancel).kind == "cancelled"


def test_unload_ignores_errors():
    def handler(req):
        raise httpx.ConnectError("down", request=req)

    asyncio.run(OllamaClient("http://x", transport=_transport(handler)).unload("m"))  # no exception

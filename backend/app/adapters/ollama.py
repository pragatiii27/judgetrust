"""Ollama HTTP adapter: discovery, metadata, streaming chat with cancellation, unload."""

import asyncio
import json
import time
from datetime import UTC, datetime

import httpx

from app.adapters.base import Generation, GenerationError, ModelInfo
from app.schemas.models import InstalledModel, OllamaStatus


def _classify(message: str) -> str:
    m = message.lower()
    if "not found" in m or ("pull" in m and "model" in m):
        return "not_found"
    if "memory" in m or "oom" in m or "cuda error" in m:
        return "oom"
    return "model_error"


class OllamaClient:
    def __init__(
        self, base_url: str, timeout_s: float = 5.0, transport: httpx.AsyncBaseTransport | None = None
    ):
        self.base_url = base_url.rstrip("/")
        self.timeout_s = timeout_s
        self._transport = transport

    def _client(self, timeout: httpx.Timeout | float | None = None) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            base_url=self.base_url, timeout=timeout or self.timeout_s, transport=self._transport
        )

    # ---------- discovery ----------

    async def status(self) -> OllamaStatus:
        now = datetime.now(UTC)
        try:
            async with self._client() as client:
                v = await client.get("/api/version")
                v.raise_for_status()
                tags = await client.get("/api/tags")
                tags.raise_for_status()
        # A connect timeout means nothing answered. On Windows a closed port isn't refused at once
        # (it retries for ~2 s), so "Ollama isn't running" often shows up as a connect timeout.
        except (httpx.ConnectError, httpx.ConnectTimeout):
            return OllamaStatus(
                reachable=False,
                url=self.base_url,
                error="Cannot connect to Ollama. Is it installed and running? Start it with `ollama serve`.",
                checked_at=now,
            )
        except httpx.TimeoutException:
            return OllamaStatus(
                reachable=False, url=self.base_url, error="Ollama did not respond in time.", checked_at=now
            )
        except httpx.HTTPStatusError as e:
            return OllamaStatus(
                reachable=False,
                url=self.base_url,
                error=f"Ollama returned HTTP {e.response.status_code}.",
                checked_at=now,
            )
        except (httpx.HTTPError, ValueError) as e:
            return OllamaStatus(
                reachable=False, url=self.base_url, error=f"Ollama error: {e}", checked_at=now
            )

        models = []
        for m in tags.json().get("models", []):
            details = m.get("details") or {}
            models.append(
                InstalledModel(
                    name=m.get("name") or m.get("model", ""),
                    digest=m.get("digest"),
                    size_bytes=m.get("size"),
                    modified_at=m.get("modified_at"),
                    family=details.get("family"),
                    parameter_size=details.get("parameter_size"),
                    quantization=details.get("quantization_level"),
                )
            )
        models.sort(key=lambda m: m.name)
        return OllamaStatus(
            reachable=True, url=self.base_url, version=v.json().get("version"), models=models, checked_at=now
        )

    async def model_info(self, model: str) -> ModelInfo:
        """Runtime metadata, including the model's real context length."""
        try:
            async with self._client() as client:
                r = await client.post("/api/show", json={"model": model})
        except (httpx.ConnectError, httpx.ConnectTimeout) as e:
            raise GenerationError("unavailable", "Cannot connect to Ollama.") from e
        except httpx.TimeoutException as e:
            raise GenerationError("timeout", "Ollama did not respond in time.") from e
        if r.status_code == 404:
            raise GenerationError("not_found", f"Model '{model}' is not installed.")
        if r.status_code >= 400:
            raise GenerationError("model_error", f"Ollama returned HTTP {r.status_code} for /api/show.")
        data = r.json()
        info = data.get("model_info") or {}
        ctx = next((v for k, v in info.items() if k.endswith(".context_length")), None)
        details = data.get("details") or {}
        thinking = data.get("thinking")
        caps = data.get("capabilities")
        values = thinking.get("values") if isinstance(thinking, dict) else None
        if isinstance(values, list):
            supports = any(v is True or isinstance(v, str) for v in values)
        elif isinstance(caps, list):
            supports = "thinking" in caps
        else:
            supports = None  # older Ollama: unknown
        return ModelInfo(
            name=model,
            digest=data.get("digest"),
            context_length=int(ctx) if isinstance(ctx, int | float) else None,
            family=details.get("family"),
            parameter_size=details.get("parameter_size"),
            quantization=details.get("quantization_level"),
            supports_thinking=supports,
            thinking_values=values,
        )

    # ---------- inference ----------

    async def chat(
        self,
        model: str,
        messages: list[dict],
        options: dict,
        *,
        format: dict | str | None = None,
        timeout_s: float = 300.0,
        cancel: asyncio.Event | None = None,
        keep_alive: str = "5m",
        think: bool | None = None,
        logprobs: int | None = None,
    ) -> Generation:
        """Streams the response so a cancel request can abort mid-generation.

        logprobs=N asks for token log-probabilities with the N most likely alternatives per token
        (Ollama 0.12.11+). Older servers ignore it; then Generation.logprobs stays None."""
        body: dict = {
            "model": model,
            "messages": messages,
            "options": options,
            "stream": True,
            "keep_alive": keep_alive,
        }
        if format is not None:
            body["format"] = format
        if think is not None:
            body["think"] = think  # only sent for models that support thinking
        if logprobs:
            body["logprobs"] = True
            body["top_logprobs"] = logprobs

        async def _run() -> Generation:
            parts: list[str] = []
            thoughts: list[str] = []
            token_lps: list[dict] = []
            got_lps = False
            final: dict = {}
            started = time.perf_counter()
            # Read timeout covers the gap between chunks, including loading the model from disk.
            timeout = httpx.Timeout(connect=5.0, read=timeout_s, write=30.0, pool=5.0)
            async with self._client(timeout) as client:
                async with client.stream("POST", "/api/chat", json=body) as resp:
                    if resp.status_code >= 400:
                        raw = (await resp.aread()).decode(errors="replace")
                        try:
                            msg = json.loads(raw).get("error", raw)
                        except ValueError:
                            msg = raw or f"HTTP {resp.status_code}"
                        kind = "not_found" if resp.status_code == 404 else _classify(msg)
                        raise GenerationError(kind, f"Ollama error: {msg}")
                    async for line in resp.aiter_lines():
                        if cancel is not None and cancel.is_set():
                            raise GenerationError("cancelled", "Cancelled by user.")
                        if not line.strip():
                            continue
                        try:
                            chunk = json.loads(line)
                        except ValueError as e:
                            raise GenerationError(
                                "bad_response", "Ollama sent a malformed stream chunk."
                            ) from e
                        if chunk.get("error"):
                            raise GenerationError(
                                _classify(chunk["error"]), f"Ollama error: {chunk['error']}"
                            )
                        msg = chunk.get("message") or {}
                        parts.append(msg.get("content") or "")
                        if msg.get("thinking"):
                            thoughts.append(msg["thinking"])
                        # Streamed chunks carry the log-probabilities of their own tokens.
                        if isinstance(chunk.get("logprobs"), list):
                            got_lps = True
                            token_lps.extend(lp for lp in chunk["logprobs"] if isinstance(lp, dict))
                        if chunk.get("done"):
                            final = chunk
                            break
            if not final:
                raise GenerationError("bad_response", "Ollama closed the stream before finishing.")
            ns = 1e-6
            return Generation(
                text="".join(parts),
                model=model,
                prompt_tokens=final.get("prompt_eval_count"),
                output_tokens=final.get("eval_count"),
                total_ms=(final["total_duration"] * ns)
                if final.get("total_duration")
                else (time.perf_counter() - started) * 1000,
                load_ms=final["load_duration"] * ns if final.get("load_duration") else None,
                eval_ms=final["eval_duration"] * ns if final.get("eval_duration") else None,
                thinking="".join(thoughts) or None,
                done_reason=final.get("done_reason"),
                raw_final={k: v for k, v in final.items() if k not in ("message", "logprobs")},
                logprobs=token_lps if got_lps and token_lps else None,
            )

        try:
            return await asyncio.wait_for(_run(), timeout=timeout_s * 2)
        except GenerationError:
            raise
        except TimeoutError as e:
            raise GenerationError("timeout", f"Model call exceeded {timeout_s * 2:.0f} s.") from e
        except (httpx.ConnectError, httpx.ConnectTimeout) as e:
            raise GenerationError("unavailable", "Cannot connect to Ollama. Is it running?") from e
        except httpx.TimeoutException as e:
            raise GenerationError("timeout", f"No output from the model for {timeout_s:.0f} s.") from e
        except httpx.HTTPError as e:
            raise GenerationError("unavailable", f"Connection to Ollama failed: {e}") from e

    async def unload(self, model: str) -> None:
        """Ask Ollama to free a model's memory now, so target and judge are never both resident."""
        try:
            async with self._client() as client:
                await client.post("/api/generate", json={"model": model, "keep_alive": 0})
        except httpx.HTTPError:
            pass  # best effort; Ollama will unload on its own timer anyway

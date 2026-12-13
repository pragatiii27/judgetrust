"""Model adapter interface. The evaluation engine only talks to this protocol, so another local
backend (llama.cpp server, an OpenAI-compatible local server) is a new class, not an engine rewrite."""

import asyncio
from dataclasses import dataclass, field
from typing import Protocol


class GenerationError(Exception):
    """A model call failed. `kind` drives retry decisions and user-facing messages."""

    # unavailable | not_found | timeout | oom | cancelled | model_error | bad_response
    def __init__(self, kind: str, message: str):
        super().__init__(message)
        self.kind = kind
        self.message = message

    @property
    def retryable(self) -> bool:
        return self.kind in ("unavailable", "timeout", "bad_response")


@dataclass
class Generation:
    text: str
    model: str
    prompt_tokens: int | None = None
    output_tokens: int | None = None
    total_ms: float | None = None
    load_ms: float | None = None
    eval_ms: float | None = None
    thinking: str | None = None  # hidden reasoning, kept separate from the answer
    done_reason: str | None = None  # "stop" | "length" | ...
    raw_final: dict = field(default_factory=dict)
    # Per-token log-probabilities when they were asked for and the server returned them, else None.
    # Each item: {"token": str, "logprob": float, "top_logprobs": [{"token": str, "logprob": float}, ...]}
    logprobs: list[dict] | None = None

    @property
    def hit_token_limit(self) -> bool:
        return self.done_reason == "length"


@dataclass
class ModelInfo:
    name: str
    digest: str | None
    context_length: int | None
    family: str | None
    parameter_size: str | None
    quantization: str | None
    # None = Ollama didn't say. Otherwise whether the model can produce separate "thinking" output.
    supports_thinking: bool | None = None
    thinking_values: list | None = None


class ModelAdapter(Protocol):
    async def chat(
        self,
        model: str,
        messages: list[dict],
        options: dict,
        *,
        format: dict | str | None = None,
        timeout_s: float = 300.0,
        cancel: asyncio.Event | None = None,
        think: bool | None = None,
        logprobs: int | None = None,
    ) -> Generation: ...

    async def unload(self, model: str) -> None: ...

    async def model_info(self, model: str) -> ModelInfo: ...

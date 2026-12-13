from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator


class TargetParams(BaseModel):
    temperature: float = Field(0.7, ge=0, le=2)
    max_tokens: int = Field(512, ge=1, le=8192)
    num_ctx: int | None = Field(None, ge=256, le=131072)
    seed: int | None = Field(None, ge=0, le=2**31 - 1)
    system_prompt: str | None = Field(None, max_length=4000)
    # Reasoning models only: "off" answers directly (default), "on" thinks first, "default" = model default.
    think: Literal["off", "on", "default"] = "off"


class JudgeParams(BaseModel):
    temperature: float = Field(0.0, ge=0, le=2)
    max_tokens: int = Field(512, ge=64, le=4096)
    num_ctx: int | None = Field(None, ge=256, le=131072)
    think: Literal["off", "on", "default"] = "off"


class ExecutionParams(BaseModel):
    max_cases: int | None = Field(None, ge=1, le=5000)
    max_retries: int = Field(2, ge=0, le=5)
    timeout_s: int = Field(300, ge=10, le=3600)


class EvaluationConfigIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str = Field("", max_length=2000)
    tags: list[str] = Field(default_factory=list, max_length=10)
    target_model: str = Field(min_length=1, max_length=200)
    judge_model: str = Field(min_length=1, max_length=200)
    dataset_version_id: str
    criteria: list[str] = Field(min_length=1, max_length=7)
    target: TargetParams = TargetParams()
    judge: JudgeParams = JudgeParams()
    execution: ExecutionParams = ExecutionParams()

    @field_validator("name")
    @classmethod
    def _strip(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Name cannot be blank.")
        return v

    @field_validator("tags")
    @classmethod
    def _tags(cls, v: list[str]) -> list[str]:
        return sorted({t.strip()[:40] for t in v if t.strip()})

    @field_validator("criteria")
    @classmethod
    def _unique(cls, v: list[str]) -> list[str]:
        return list(dict.fromkeys(v))


class Check(BaseModel):
    id: str
    label: str
    status: str  # ok | warn | fail
    message: str


class PreflightOut(BaseModel):
    ok: bool
    checks: list[Check]
    case_count: int | None = None
    model_calls: int | None = None


class CriterionOut(BaseModel):
    id: str
    name: str
    description: str
    requires_all: list[str]
    requires_any: list[str]


class RunSummary(BaseModel):
    id: str
    kind: str = "evaluation"  # evaluation | comparison | security
    experiment_id: str
    experiment_name: str
    description: str = ""
    run_number: int
    is_baseline: bool = False
    parent_run_id: str | None
    status: str
    phase: str | None
    target_model: str
    judge_model: str
    dataset_name: str
    criteria: list[str]
    total_cases: int
    done_cases: int
    counts: dict[str, int]  # by verdict, plus "pending"
    error: str | None
    created_at: datetime
    started_at: datetime | None
    finished_at: datetime | None
    elapsed_s: float


class ExperimentRow(BaseModel):
    id: str
    name: str
    description: str
    tags: list[str]
    created_at: datetime
    run_count: int
    latest_run: RunSummary


class ExperimentsPage(BaseModel):
    items: list[ExperimentRow]
    total: int
    page: int
    page_size: int


class Activity(BaseModel):
    case_idx: int | None
    operation: str
    since: datetime


class RunDetail(RunSummary):
    config: dict
    tags: list[str]
    activity: Activity | None
    sibling_runs: list[dict]


class CaseRow(BaseModel):
    id: str
    idx: int
    prompt: str
    status: str
    verdict: str | None
    criteria: dict[str, str]
    target_latency_ms: float | None
    error: str | None


class CasesPage(BaseModel):
    items: list[CaseRow]
    total: int
    page: int
    page_size: int


class ResponseOut(BaseModel):
    id: str
    role: str
    criterion: str | None
    attempt: int
    model: str
    model_digest: str | None
    request: dict
    text: str | None
    prompt_tokens: int | None
    output_tokens: int | None
    latency_ms: float | None
    load_ms: float | None
    eval_ms: float | None
    thinking: str | None = None
    done_reason: str | None = None
    error: str | None
    created_at: datetime


class JudgementOut(BaseModel):
    criterion: str
    verdict: str
    rationale: str | None
    confidence: float | None
    confidence_source: str
    token_confidence: float | None = None
    parse_status: str
    response_id: str | None


class CaseDetail(BaseModel):
    id: str
    run_id: str
    idx: int
    prompt: str
    expected: str | None
    context: str | None
    metadata: dict
    status: str
    verdict: str | None
    target_output: str | None
    error: str | None
    judgements: list[JudgementOut]
    responses: list[ResponseOut]
    # Your own labels for this case (read-only here; labeling happens blind in the Reliability Lab).
    human_labels: list[dict] = []
    prev_id: str | None
    next_id: str | None


class LogOut(BaseModel):
    id: str
    ts: datetime
    level: str
    message: str
    data: dict | None


class ControlIn(BaseModel):
    action: str = Field(pattern="^(pause|resume|cancel|retry_errors)$")

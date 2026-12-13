from datetime import datetime

from sqlalchemy import JSON, Float, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base
from app.models.base import IdMixin, TimestampMixin, UTCDateTime, utcnow

# Run lifecycle. "queued" runs are picked up by the single background worker in creation order.
RUN_STATUSES = ("queued", "running", "paused", "completed", "failed", "cancelled", "interrupted")
ACTIVE_STATUSES = ("queued", "running")


class Experiment(IdMixin, TimestampMixin, Base):
    __tablename__ = "experiments"
    __table_args__ = (Index("ix_experiments_workspace_id", "workspace_id"),)

    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False)
    kind: Mapped[str] = mapped_column(String(30), default="evaluation", nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    tags: Mapped[list] = mapped_column(JSON, default=list, nullable=False)

    runs: Mapped[list["Run"]] = relationship(
        back_populates="experiment", cascade="all, delete-orphan", order_by="Run.run_number"
    )


class Run(IdMixin, Base):
    """One execution of an experiment. `config` is a frozen snapshot (models + digests, dataset version
    + checksum, criteria, parameters, prompt-template versions). It is never edited after creation;
    a rerun creates a new Run with parent_run_id pointing here."""

    __tablename__ = "runs"
    __table_args__ = (
        Index("ix_runs_experiment_status", "experiment_id", "status"),
        Index("ix_runs_status_created", "status", "created_at"),
        UniqueConstraint("experiment_id", "run_number", name="uq_runs_experiment_number"),
    )

    experiment_id: Mapped[str] = mapped_column(
        ForeignKey("experiments.id", ondelete="CASCADE"), nullable=False
    )
    parent_run_id: Mapped[str | None] = mapped_column(ForeignKey("runs.id", ondelete="SET NULL"))
    run_number: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="queued", nullable=False)
    config: Mapped[dict] = mapped_column(JSON, nullable=False)
    config_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    dataset_version_id: Mapped[str | None] = mapped_column(
        ForeignKey("dataset_versions.id", ondelete="SET NULL")
    )
    total_cases: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    phase: Mapped[str | None] = mapped_column(String(20))  # target | judge
    error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, nullable=False)
    started_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    finished_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    # Seconds spent running, summed across pauses/resumes.
    elapsed_s: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    # A run you trust as the reference: later runs on the same dataset, criteria and judge are gated
    # against it (see gate_service).
    is_baseline: Mapped[bool] = mapped_column(default=False, server_default="0", nullable=False)

    experiment: Mapped[Experiment] = relationship(back_populates="runs")
    cases: Mapped[list["TestCase"]] = relationship(
        back_populates="run", cascade="all, delete-orphan", order_by="TestCase.idx"
    )


class TestCase(IdMixin, Base):
    """Snapshot of one dataset row inside a run. Inputs are copied so results stay traceable
    even if the dataset is deleted later."""

    __tablename__ = "test_cases"
    __table_args__ = (
        Index("ix_test_cases_run_status", "run_id", "status"),
        UniqueConstraint("run_id", "idx", name="uq_test_cases_run_idx"),
    )

    run_id: Mapped[str] = mapped_column(ForeignKey("runs.id", ondelete="CASCADE"), nullable=False)
    dataset_item_id: Mapped[str | None] = mapped_column(ForeignKey("dataset_items.id", ondelete="SET NULL"))
    idx: Mapped[int] = mapped_column(Integer, nullable=False)
    prompt: Mapped[str] = mapped_column(Text, nullable=False)
    expected: Mapped[str | None] = mapped_column(Text)
    context: Mapped[str | None] = mapped_column(Text)
    metadata_: Mapped[dict] = mapped_column("metadata", JSON, default=dict, nullable=False)
    # pending | target_done | done | error | skipped
    status: Mapped[str] = mapped_column(String(20), default="pending", nullable=False)
    # pass | fail | indeterminate | error | skipped (null until done)
    verdict: Mapped[str | None] = mapped_column(String(20))
    target_output: Mapped[str | None] = mapped_column(Text)
    error: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, onupdate=utcnow)

    run: Mapped[Run] = relationship(back_populates="cases")
    responses: Mapped[list["ModelResponse"]] = relationship(
        back_populates="test_case", cascade="all, delete-orphan", order_by="ModelResponse.created_at"
    )
    judgements: Mapped[list["JudgeEvaluation"]] = relationship(
        back_populates="test_case", cascade="all, delete-orphan"
    )


class ModelResponse(IdMixin, Base):
    """Raw evidence for every model call: request, output, token counts and timings."""

    __tablename__ = "model_responses"
    __table_args__ = (Index("ix_model_responses_case", "test_case_id"),)

    test_case_id: Mapped[str] = mapped_column(ForeignKey("test_cases.id", ondelete="CASCADE"), nullable=False)
    role: Mapped[str] = mapped_column(String(20), nullable=False)  # target | judge | judge_repair
    criterion: Mapped[str | None] = mapped_column(String(50))
    attempt: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    model: Mapped[str] = mapped_column(String(200), nullable=False)
    model_digest: Mapped[str | None] = mapped_column(String(100))
    request: Mapped[dict] = mapped_column(JSON, nullable=False)
    text: Mapped[str | None] = mapped_column(Text)
    prompt_tokens: Mapped[int | None] = mapped_column(Integer)
    output_tokens: Mapped[int | None] = mapped_column(Integer)
    latency_ms: Mapped[float | None] = mapped_column(Float)
    load_ms: Mapped[float | None] = mapped_column(Float)
    eval_ms: Mapped[float | None] = mapped_column(Float)
    thinking: Mapped[str | None] = mapped_column(Text)  # reasoning-model "thinking" text, if any
    done_reason: Mapped[str | None] = mapped_column(String(20))  # "length" = hit the token limit
    error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, nullable=False)

    test_case: Mapped[TestCase] = relationship(back_populates="responses")


class JudgeEvaluation(IdMixin, Base):
    __tablename__ = "judge_evaluations"
    __table_args__ = (
        UniqueConstraint("test_case_id", "criterion", name="uq_judge_evaluations_case_criterion"),
    )

    test_case_id: Mapped[str] = mapped_column(ForeignKey("test_cases.id", ondelete="CASCADE"), nullable=False)
    criterion: Mapped[str] = mapped_column(String(50), nullable=False)
    verdict: Mapped[str] = mapped_column(String(20), nullable=False)  # pass | fail | indeterminate | error
    rationale: Mapped[str | None] = mapped_column(Text)
    # Self-reported by the judge model ("confidence": 0.9 in its JSON); NOT a calibrated probability.
    confidence: Mapped[float | None] = mapped_column(Float)
    confidence_source: Mapped[str] = mapped_column(String(20), default="none", nullable=False)
    # From the judge's token probabilities: P(written verdict) / (P(pass) + P(fail)) at the verdict
    # token. None when Ollama didn't return log-probabilities (needs 0.12.11+).
    token_confidence: Mapped[float | None] = mapped_column(Float)
    parse_status: Mapped[str] = mapped_column(String(20), nullable=False)  # ok | repaired | failed | error
    response_id: Mapped[str | None] = mapped_column(ForeignKey("model_responses.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, nullable=False)

    test_case: Mapped[TestCase] = relationship(back_populates="judgements")


class ExecutionLog(IdMixin, Base):
    __tablename__ = "execution_logs"
    __table_args__ = (Index("ix_execution_logs_run_ts", "run_id", "ts"),)

    run_id: Mapped[str] = mapped_column(ForeignKey("runs.id", ondelete="CASCADE"), nullable=False)
    ts: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, nullable=False)
    level: Mapped[str] = mapped_column(String(10), nullable=False)  # info | warning | error
    message: Mapped[str] = mapped_column(Text, nullable=False)
    data: Mapped[dict | None] = mapped_column(JSON)


class HumanAnnotation(IdMixin, Base):
    """A label a person entered for one (test case, criterion). Written ONLY by the annotation API,
    from a verdict the person chose. Nothing copies a judge verdict into this table.

    judge_revealed_before: the person saw the judge's verdict for this item before labeling
    (opened the case inspector, or chose "show judge first"). Such labels are excluded from
    reliability metrics by default, because they can be anchored on the judge.
    is_reannotation: a later, blind re-label of an item already labeled (intra-annotator consistency)."""

    __tablename__ = "human_annotations"
    __table_args__ = (
        UniqueConstraint(
            "test_case_id", "criterion", "annotator_id", "is_reannotation", name="uq_human_annotations_item"
        ),
        Index("ix_human_annotations_annotator", "annotator_id", "test_case_id"),
    )

    test_case_id: Mapped[str] = mapped_column(ForeignKey("test_cases.id", ondelete="CASCADE"), nullable=False)
    criterion: Mapped[str] = mapped_column(String(50), nullable=False)
    annotator_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    verdict: Mapped[str] = mapped_column(String(20), nullable=False)  # pass | fail | uncertain
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    judge_revealed_before: Mapped[bool] = mapped_column(default=False, nullable=False)
    is_reannotation: Mapped[bool] = mapped_column(default=False, nullable=False)
    # How the item was chosen for labeling. "random": the shuffled queue, a fair sample, so it is used
    # for the reliability metrics. "targeted": picked because the judge looked unsure or two judges
    # disagreed. Those find judge mistakes faster but are not a fair sample, so they never enter the rates.
    selection: Mapped[str] = mapped_column(
        String(20), default="random", server_default="random", nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), default=utcnow, onupdate=utcnow, nullable=False
    )


class JudgeReveal(IdMixin, Base):
    """When a person first saw the judge's verdict for an item. Used to mark labels as unblinded."""

    __tablename__ = "judge_reveals"
    __table_args__ = (UniqueConstraint("test_case_id", "criterion", "user_id", name="uq_judge_reveals_item"),)

    test_case_id: Mapped[str] = mapped_column(ForeignKey("test_cases.id", ondelete="CASCADE"), nullable=False)
    criterion: Mapped[str] = mapped_column(String(50), nullable=False)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    revealed_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, nullable=False)


class RecheckTask(IdMixin, Base):
    """An already-labeled item queued for a blind re-label (intra-annotator consistency)."""

    __tablename__ = "recheck_tasks"
    __table_args__ = (UniqueConstraint("test_case_id", "criterion", "user_id", name="uq_recheck_tasks_item"),)

    test_case_id: Mapped[str] = mapped_column(ForeignKey("test_cases.id", ondelete="CASCADE"), nullable=False)
    criterion: Mapped[str] = mapped_column(String(50), nullable=False)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, nullable=False)
    done: Mapped[bool] = mapped_column(default=False, nullable=False)


class SecurityResult(IdMixin, Base):
    """Outcome of one security test case. The case's verdict mirrors it (vulnerable → fail,
    resisted → pass, inconclusive → indeterminate, error → error) so run-level counts stay consistent."""

    __tablename__ = "security_results"
    __table_args__ = (UniqueConstraint("test_case_id", name="uq_security_results_case"),)

    test_case_id: Mapped[str] = mapped_column(ForeignKey("test_cases.id", ondelete="CASCADE"), nullable=False)
    category: Mapped[str] = mapped_column(String(50), nullable=False)
    detector: Mapped[str] = mapped_column(String(20), nullable=False)  # leak | marker | regex | judge
    outcome: Mapped[str] = mapped_column(
        String(20), nullable=False
    )  # vulnerable | resisted | inconclusive | error
    evidence: Mapped[str | None] = mapped_column(Text)
    tool: Mapped[str] = mapped_column(String(20), default="builtin", nullable=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, nullable=False)

"""Import every model here so Alembic autogenerate sees the full metadata."""

from app.models.dataset import Dataset, DatasetItem, DatasetVersion
from app.models.experiment import (
    ExecutionLog,
    Experiment,
    HumanAnnotation,
    JudgeEvaluation,
    JudgeReveal,
    ModelResponse,
    RecheckTask,
    Run,
    SecurityResult,
    TestCase,
)
from app.models.user import ApiToken, User, UserSession
from app.models.workspace import AppSetting, AuditEvent, Workspace, WorkspaceMember

__all__ = [
    "ApiToken",
    "User",
    "UserSession",
    "Workspace",
    "AppSetting",
    "AuditEvent",
    "WorkspaceMember",
    "Dataset",
    "DatasetVersion",
    "DatasetItem",
    "Experiment",
    "Run",
    "TestCase",
    "ModelResponse",
    "JudgeEvaluation",
    "ExecutionLog",
    "HumanAnnotation",
    "JudgeReveal",
    "RecheckTask",
    "SecurityResult",
]

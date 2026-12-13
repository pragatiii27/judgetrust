from datetime import datetime

from pydantic import BaseModel, Field


class MappingIn(BaseModel):
    prompt: str = Field(min_length=1)
    expected: str | None = None
    context: str | None = None
    metadata: list[str] = []


class PreviewOut(BaseModel):
    format: str
    columns: list[str]
    row_count: int
    sample_rows: list[dict]
    suggested_mapping: dict
    warnings: list[str]


class DatasetVersionOut(BaseModel):
    id: str
    version: int
    checksum_sha256: str
    source_filename: str | None
    source_format: str
    column_mapping: dict
    columns: list[str]
    row_count: int
    fields: list[str]  # which of prompt/expected/context are present
    created_at: datetime


class DatasetOut(BaseModel):
    id: str
    name: str
    description: str
    task_type: str
    is_sample: bool
    created_at: datetime
    latest: DatasetVersionOut | None
    runs_using: int = 0


class DatasetDetailOut(DatasetOut):
    versions: list[DatasetVersionOut]


class DatasetItemOut(BaseModel):
    id: str
    idx: int
    prompt: str
    expected: str | None
    context: str | None
    metadata: dict


class ItemsPage(BaseModel):
    items: list[DatasetItemOut]
    total: int

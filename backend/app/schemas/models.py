from datetime import datetime

from pydantic import BaseModel


class InstalledModel(BaseModel):
    name: str
    digest: str | None = None
    size_bytes: int | None = None
    modified_at: datetime | None = None
    family: str | None = None
    parameter_size: str | None = None
    quantization: str | None = None


class OllamaStatus(BaseModel):
    reachable: bool
    url: str
    version: str | None = None
    models: list[InstalledModel] = []
    error: str | None = None
    checked_at: datetime

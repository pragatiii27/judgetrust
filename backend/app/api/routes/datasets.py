import json

from fastapi import APIRouter, File, Form, Query, UploadFile
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import func, select

from app.api.deps import Ctx
from app.core.errors import AppError
from app.datasets import parsing
from app.models import Dataset, DatasetItem, DatasetVersion
from app.schemas.datasets import (
    DatasetDetailOut,
    DatasetItemOut,
    DatasetOut,
    ItemsPage,
    MappingIn,
    PreviewOut,
)
from app.services import audit_service
from app.services import dataset_service as svc

router = APIRouter(prefix="/api/datasets", tags=["datasets"])


async def _read(file: UploadFile) -> bytes:
    raw = await file.read(parsing.MAX_BYTES + 1)
    if len(raw) > parsing.MAX_BYTES:
        raise AppError(
            413, "file_too_large", f"The file is larger than {parsing.MAX_BYTES // (1024 * 1024)} MB."
        )
    return raw


def _dataset_error(e: parsing.DatasetError) -> AppError:
    return AppError(422, "invalid_dataset", e.message, e.details or None)


@router.get("", response_model=list[DatasetOut])
def list_datasets(ctx: Ctx):
    rows = ctx.db.scalars(
        select(Dataset)
        .where(Dataset.workspace_id == ctx.workspace.id)
        .order_by(Dataset.is_sample, Dataset.created_at.desc())
    )
    return [svc.dataset_out(ctx.db, d) for d in rows]


@router.post("/preview", response_model=PreviewOut)
async def preview(ctx: Ctx, file: UploadFile = File(...)):
    """Parses the file without saving anything, so the user can check it and map columns."""
    raw = await _read(file)
    try:
        table = parsing.parse_upload(file.filename or "", raw)
    except parsing.DatasetError as e:
        raise _dataset_error(e) from e
    return PreviewOut(
        format=table.format,
        columns=table.columns,
        row_count=len(table.rows),
        sample_rows=table.rows[:10],
        suggested_mapping=parsing.suggest_mapping(table.columns),
        warnings=table.warnings,
    )


@router.post("", response_model=DatasetDetailOut, status_code=201)
async def create(
    ctx: Ctx,
    file: UploadFile = File(...),
    name: str = Form(..., min_length=1, max_length=200),
    mapping: str = Form(...),
    description: str = Form("", max_length=2000),
    task_type: str = Form("general", max_length=50),
):
    try:
        m = MappingIn.model_validate(json.loads(mapping))
    except (ValueError, ValidationError) as e:
        raise AppError(422, "validation_error", "Column mapping is not valid JSON.") from e
    raw = await _read(file)
    try:
        ds = svc.create_from_upload(
            ctx.db,
            ctx.workspace,
            name=name.strip(),
            description=description,
            task_type=task_type,
            filename=file.filename or "upload",
            raw=raw,
            mapping=parsing.Mapping(
                prompt=m.prompt, expected=m.expected, context=m.context, metadata=m.metadata
            ),
        )
    except parsing.DatasetError as e:
        raise _dataset_error(e) from e
    audit_service.log(ctx, "dataset.create", ds.name, "dataset", ds.id)
    return svc.dataset_out(ctx.db, ds, detail=True)


@router.post("/samples", response_model=list[DatasetOut])
def install_samples(ctx: Ctx):
    if svc.install_samples(ctx.db, ctx.workspace):
        audit_service.log(ctx, "dataset.samples", "Sample datasets")
    return list_datasets(ctx)


@router.get("/{dataset_id}", response_model=DatasetDetailOut)
def get_dataset(dataset_id: str, ctx: Ctx):
    return svc.dataset_out(ctx.db, svc.get_dataset(ctx.db, ctx.workspace, dataset_id), detail=True)


@router.get("/versions/{version_id}/items", response_model=ItemsPage)
def items(version_id: str, ctx: Ctx, offset: int = Query(0, ge=0), limit: int = Query(20, ge=1, le=200)):
    v = ctx.db.scalar(
        select(DatasetVersion)
        .join(Dataset)
        .where(DatasetVersion.id == version_id, Dataset.workspace_id == ctx.workspace.id)
    )
    if v is None:
        raise AppError(404, "not_found", "Dataset version not found.")
    total = ctx.db.scalar(select(func.count()).select_from(DatasetItem).where(DatasetItem.version_id == v.id))
    rows = ctx.db.scalars(
        select(DatasetItem)
        .where(DatasetItem.version_id == v.id)
        .order_by(DatasetItem.idx)
        .offset(offset)
        .limit(limit)
    )
    return ItemsPage(
        items=[
            DatasetItemOut(
                id=r.id,
                idx=r.idx,
                prompt=r.prompt,
                expected=r.expected,
                context=r.context,
                metadata=r.metadata_,
            )
            for r in rows
        ],
        total=total,
    )


class EditRow(BaseModel):
    prompt: str = ""
    expected: str | None = None
    context: str | None = None
    metadata: dict = Field(default_factory=dict)


class EditIn(BaseModel):
    base_version_id: str
    rows: list[EditRow]
    name: str | None = Field(None, max_length=200)
    description: str | None = Field(None, max_length=2000)


@router.put("/{dataset_id}", response_model=DatasetDetailOut)
def edit(dataset_id: str, body: EditIn, ctx: Ctx):
    """Save edited rows as a new version (runs keep the version they used)."""
    ds, new = svc.edit_dataset(
        ctx.db,
        ctx.workspace,
        dataset_id,
        body.base_version_id,
        [r.model_dump() for r in body.rows],
        body.name,
        body.description,
    )
    summary = f"{ds.name} → v{new.version} ({new.row_count} rows)" if new else f"{ds.name} (details only)"
    audit_service.log(ctx, "dataset.edit", summary, "dataset", ds.id)
    return svc.dataset_out(ctx.db, ds, detail=True)


@router.delete("/{dataset_id}", status_code=204)
def delete(dataset_id: str, ctx: Ctx):
    name = svc.delete_dataset(ctx.db, ctx.workspace, dataset_id)
    audit_service.log(ctx, "dataset.delete", name or "", "dataset", dataset_id)

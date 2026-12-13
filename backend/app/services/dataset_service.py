from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.datasets import parsing, samples
from app.models import Dataset, DatasetItem, DatasetVersion, Experiment, Run, Workspace
from app.schemas.datasets import DatasetDetailOut, DatasetOut, DatasetVersionOut


def version_out(v: DatasetVersion) -> DatasetVersionOut:
    m = v.column_mapping
    return DatasetVersionOut(
        id=v.id,
        version=v.version,
        checksum_sha256=v.checksum_sha256,
        source_filename=v.source_filename,
        source_format=v.source_format,
        column_mapping=m,
        columns=v.columns,
        row_count=v.row_count,
        fields=["prompt"] + [f for f in ("expected", "context") if m.get(f)],
        created_at=v.created_at,
    )


def runs_using(db: Session, ds: Dataset) -> int:
    ids = [v.id for v in ds.versions]
    if not ids:
        return 0
    return db.scalar(select(func.count()).select_from(Run).where(Run.dataset_version_id.in_(ids))) or 0


def dataset_out(db: Session, ds: Dataset, detail: bool = False):
    base = dict(
        id=ds.id,
        name=ds.name,
        description=ds.description,
        task_type=ds.task_type,
        is_sample=ds.is_sample,
        created_at=ds.created_at,
        latest=version_out(ds.versions[-1]) if ds.versions else None,
        runs_using=runs_using(db, ds),
    )
    if detail:
        return DatasetDetailOut(**base, versions=[version_out(v) for v in ds.versions])
    return DatasetOut(**base)


def get_dataset(db: Session, ws: Workspace, dataset_id: str) -> Dataset:
    ds = db.scalar(select(Dataset).where(Dataset.id == dataset_id, Dataset.workspace_id == ws.id))
    if ds is None:
        raise AppError(404, "not_found", "Dataset not found.")
    return ds


def _add_version(
    db: Session,
    ds: Dataset,
    items: list[parsing.Item],
    mapping: dict,
    columns: list[str],
    fmt: str,
    filename: str | None,
) -> DatasetVersion:
    number = (max((v.version for v in ds.versions), default=0)) + 1
    v = DatasetVersion(
        dataset=ds,
        version=number,
        checksum_sha256=parsing.checksum(items),
        source_filename=filename,
        source_format=fmt,
        column_mapping=mapping,
        columns=columns,
        row_count=len(items),
    )
    db.add(v)
    db.flush()
    for i, it in enumerate(items):
        db.add(
            DatasetItem(
                version_id=v.id,
                idx=i,
                prompt=it.prompt,
                expected=it.expected,
                context=it.context,
                metadata_=it.metadata,
            )
        )
    return v


def create_from_upload(
    db: Session,
    ws: Workspace,
    *,
    name: str,
    description: str,
    task_type: str,
    filename: str,
    raw: bytes,
    mapping: parsing.Mapping,
) -> Dataset:
    table = parsing.parse_upload(filename, raw)
    items = parsing.apply_mapping(table, mapping)
    ds = Dataset(workspace_id=ws.id, name=name, description=description, task_type=task_type)
    db.add(ds)
    db.flush()
    _add_version(db, ds, items, mapping.as_dict(), table.columns, table.format, filename)
    db.commit()
    db.refresh(ds)
    return ds


def install_samples(db: Session, ws: Workspace) -> list[Dataset]:
    """Adds any sample dataset that isn't present. Idempotent."""
    existing = set(
        db.scalars(select(Dataset.name).where(Dataset.workspace_id == ws.id, Dataset.is_sample.is_(True)))
    )
    created = []
    for s in samples.SAMPLES:
        if s["name"] in existing:
            continue
        items = [
            parsing.Item(
                prompt=r["prompt"],
                expected=r.get("expected"),
                context=r.get("context"),
                metadata=r.get("metadata", {}),
            )
            for r in s["items"]
        ]
        has = {f for f in ("expected", "context") if any(getattr(i, f) for i in items)}
        meta_cols = sorted({k for i in items for k in i.metadata})
        mapping = {
            "prompt": "prompt",
            "expected": "expected" if "expected" in has else None,
            "context": "context" if "context" in has else None,
            "metadata": meta_cols,
        }
        columns = ["prompt", *sorted(has), *meta_cols]
        ds = Dataset(
            workspace_id=ws.id,
            name=s["name"],
            description=s["description"],
            task_type=s["task_type"],
            is_sample=True,
        )
        db.add(ds)
        db.flush()
        _add_version(db, ds, items, mapping, columns, "sample", None)
        created.append(ds)
    db.commit()
    return created


MAX_FIELD_CHARS = 50_000


def edit_dataset(
    db: Session,
    ws: Workspace,
    dataset_id: str,
    base_version_id: str,
    rows: list[dict],
    name: str | None = None,
    description: str | None = None,
) -> tuple[Dataset, DatasetVersion | None]:
    """Saves edited rows as a NEW version. Versions are never changed in place, so every finished run
    still points at exactly the data it used. Name and description can change without a new version."""
    ds = get_dataset(db, ws, dataset_id)
    latest = ds.versions[-1] if ds.versions else None
    if latest is None or latest.id != base_version_id:
        raise AppError(
            409,
            "version_conflict",
            "This dataset changed since you opened it (a newer version exists). Reload, then make your edits again.",
        )
    if not rows:
        raise AppError(422, "empty_dataset", "A dataset needs at least one row.")
    if len(rows) > parsing.MAX_ROWS:
        raise AppError(422, "too_many_rows", f"Too many rows. The limit is {parsing.MAX_ROWS}.")
    items: list[parsing.Item] = []
    for n, r in enumerate(rows, start=1):
        prompt = (r.get("prompt") or "").strip()
        if not prompt:
            raise AppError(422, "empty_prompt", f"Row {n} has no prompt. Every row needs one.")
        fields = {k: (r.get(k) or None) for k in ("expected", "context")}
        for k, v in (("prompt", prompt), *fields.items()):
            if v is not None and len(v) > MAX_FIELD_CHARS:
                raise AppError(
                    422, "field_too_long", f"Row {n}: {k} is longer than {MAX_FIELD_CHARS} characters."
                )
        meta = r.get("metadata") or {}
        if not isinstance(meta, dict):
            raise AppError(422, "bad_metadata", f"Row {n}: metadata must be key/value pairs.")
        items.append(
            parsing.Item(prompt=prompt, expected=fields["expected"], context=fields["context"], metadata=meta)
        )

    if name is not None and name.strip():
        ds.name = name.strip()[:200]
    if description is not None:
        ds.description = description[:2000]
    new = None
    if parsing.checksum(items) != latest.checksum_sha256:
        has = {f for f in ("expected", "context") if any(getattr(i, f) for i in items)}
        meta_cols = sorted({k for i in items for k in i.metadata})
        mapping = {
            "prompt": "prompt",
            "expected": "expected" if "expected" in has else None,
            "context": "context" if "context" in has else None,
            "metadata": meta_cols,
        }
        new = _add_version(db, ds, items, mapping, ["prompt", *sorted(has), *meta_cols], "edit", None)
    db.commit()
    db.refresh(ds)
    return ds, new


def delete_dataset(db: Session, ws: Workspace, dataset_id: str) -> str:
    ds = get_dataset(db, ws, dataset_id)
    name = ds.name
    ids = [v.id for v in ds.versions]
    active = (
        db.scalar(
            select(func.count())
            .select_from(Run)
            .join(Experiment)
            .where(Run.dataset_version_id.in_(ids), Run.status.in_(("queued", "running")))
        )
        if ids
        else 0
    )
    if active:
        raise AppError(
            409,
            "dataset_in_use",
            "A queued or running evaluation is using this dataset. Wait for it to finish or cancel it first.",
        )
    db.delete(ds)  # finished runs keep their own copy of every input (test_cases)
    db.commit()
    return name

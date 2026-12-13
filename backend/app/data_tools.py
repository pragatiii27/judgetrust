"""Backup, restore and export, run from the command line only.

These stay off the web API on purpose: a database copy contains password hashes and every
workspace, so it's never something a browser should be able to download.
"""

import json
import sqlite3
from datetime import UTC, date, datetime
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.engine import make_url

from app import __version__
from app.core.db import Base

# Never exported: credentials and login state.
SECRET_TABLES = {"users", "sessions", "api_tokens"}


class DataToolError(Exception):
    pass


def db_path(database_url: str) -> Path:
    url = make_url(database_url)
    if url.get_backend_name() != "sqlite" or not url.database or url.database == ":memory:":
        raise DataToolError("Backup and restore work with a SQLite database file only.")
    return Path(url.database)


def _check_sqlite(path: Path) -> str:
    """Returns the schema revision, or raises if this isn't a healthy JudgeTrust database."""
    try:
        con = sqlite3.connect(f"file:{path.as_posix()}?mode=ro", uri=True)
        try:
            if con.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                raise DataToolError(f"{path} is damaged (integrity check failed).")
            row = con.execute("SELECT version_num FROM alembic_version").fetchone()
        finally:
            con.close()
    except sqlite3.DatabaseError as e:
        raise DataToolError(f"{path} is not a JudgeTrust database ({e}).") from None
    if not row:
        raise DataToolError(f"{path} has no schema version.")
    return row[0]


def backup(database_url: str, out: Path | None = None) -> Path:
    """A consistent copy via SQLite's online backup, safe while JudgeTrust is running."""
    src = db_path(database_url)
    if not src.is_file():
        raise DataToolError(f"No database at {src}.")
    if out is None:
        out = src.parent / "backups" / f"judgetrust-{datetime.now():%Y%m%d-%H%M%S}.db"
    if out.exists():
        raise DataToolError(f"{out} already exists.")
    out.parent.mkdir(parents=True, exist_ok=True)
    _copy_db(src, out)
    _check_sqlite(out)
    return out


def _copy_db(src: Path, dst: Path) -> None:
    """Copies one SQLite database over another through SQLite itself (its online backup), never by
    moving files. That works on Windows even when the file is open, and SQLite's locks keep it consistent."""
    s = sqlite3.connect(src)
    d = sqlite3.connect(dst)
    try:
        with d:
            s.backup(d)
    finally:
        d.close()
        s.close()


def restore(database_url: str, backup_file: Path) -> tuple[Path, Path | None]:
    """Replaces the database's contents with a backup. A copy of the current one is kept next to it first.
    Stop JudgeTrust before running this. Newer migrations apply on the next start."""
    if not backup_file.is_file():
        raise DataToolError(f"No file at {backup_file}.")
    _check_sqlite(backup_file)
    dst = db_path(database_url)
    kept = None
    if dst.exists():
        kept = dst.with_name(f"{dst.stem}.before-restore-{datetime.now():%Y%m%d-%H%M%S}{dst.suffix}")
        _copy_db(dst, kept)
        _check_sqlite(kept)
    dst.parent.mkdir(parents=True, exist_ok=True)
    try:
        _copy_db(backup_file, dst)
    except sqlite3.OperationalError as e:
        raise DataToolError(
            f"Couldn't write the database ({e}). Is JudgeTrust still running? Stop it first."
        ) from None
    return dst, kept


def _jsonable(v):
    if isinstance(v, datetime | date):
        return v.isoformat()
    if isinstance(v, bytes):
        return None
    return v


def export_workspace(db, workspace_id: str) -> dict:
    """Everything in one workspace as plain JSON: datasets, runs, cases, responses, verdicts, labels.
    Rows are found by following foreign keys from the workspace. No credentials are included."""
    tables: dict[str, list[dict]] = {}
    ids: dict[str, set] = {"workspaces": {workspace_id}}
    for t in Base.metadata.sorted_tables:
        if t.name in SECRET_TABLES:
            continue
        if t.name == "workspaces":
            rows = db.execute(select(t).where(t.c.id == workspace_id)).mappings().all()
        else:
            links = [
                (c, fk.column.table.name)
                for c in t.columns
                for fk in c.foreign_keys
                if fk.column.table.name in ids and fk.column.table.name != t.name
            ]
            if not links:
                continue
            col, parent = links[0]  # the first owning parent is enough; the walk is a tree
            parent_ids = list(ids[parent])
            rows = []
            for i in range(0, len(parent_ids), 500):
                rows += db.execute(select(t).where(col.in_(parent_ids[i : i + 500]))).mappings().all()
        tables[t.name] = [{k: _jsonable(v) for k, v in r.items()} for r in rows]
        if "id" in t.c:
            ids[t.name] = {r["id"] for r in rows}
    return {
        "format": "judgetrust-workspace-export",
        "format_version": 1,
        "app_version": __version__,
        "exported_at": datetime.now(UTC).isoformat(),
        "note": "Plain data for analysis or archiving. Credentials are never included.",
        "counts": {k: len(v) for k, v in tables.items()},
        "tables": tables,
    }


def write_export(data: dict, out: Path) -> None:
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")

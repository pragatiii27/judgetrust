"""Parse uploaded CSV / JSON / JSONL files into a table, then map columns to dataset fields."""

import csv
import hashlib
import io
import json
from dataclasses import dataclass, field

MAX_BYTES = 10 * 1024 * 1024
MAX_ROWS = 5000

PROMPT_HINTS = ["prompt", "question", "input", "instruction", "query", "user_input"]
EXPECTED_HINTS = [
    "expected",
    "expected_answer",
    "answer",
    "reference",
    "reference_answer",
    "ground_truth",
    "target",
    "output",
]
CONTEXT_HINTS = ["context", "reference_context", "passage", "document", "contexts", "source"]


class DatasetError(Exception):
    def __init__(self, message: str, details: list | None = None):
        super().__init__(message)
        self.message = message
        self.details = details or []


@dataclass
class Table:
    format: str
    columns: list[str]
    rows: list[dict[str, str | None]]
    warnings: list[str] = field(default_factory=list)


@dataclass
class Mapping:
    prompt: str
    expected: str | None = None
    context: str | None = None
    metadata: list[str] = field(default_factory=list)

    def as_dict(self) -> dict:
        return {
            "prompt": self.prompt,
            "expected": self.expected,
            "context": self.context,
            "metadata": self.metadata,
        }


@dataclass
class Item:
    prompt: str
    expected: str | None
    context: str | None
    metadata: dict


def _cell(v: object) -> str | None:
    if v is None:
        return None
    if isinstance(v, str):
        return v
    if isinstance(v, bool | int | float):
        return str(v)
    return json.dumps(v, ensure_ascii=False)  # nested values are kept as JSON text


def _decode(raw: bytes) -> str:
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError as e:
        raise DatasetError(
            "The file is not valid UTF-8 text. Save it as UTF-8 (in Excel: 'CSV UTF-8') and try again."
        ) from e


def parse_upload(filename: str, raw: bytes) -> Table:
    if len(raw) == 0:
        raise DatasetError("The file is empty.")
    if len(raw) > MAX_BYTES:
        raise DatasetError(f"The file is larger than {MAX_BYTES // (1024 * 1024)} MB.")
    name = filename.lower()
    text = _decode(raw)
    if name.endswith(".csv") or name.endswith(".tsv"):
        return _parse_csv(text, tsv=name.endswith(".tsv"))
    if name.endswith(".jsonl"):
        return _parse_jsonl(text)
    if name.endswith(".json"):
        return _parse_json(text)
    raise DatasetError("Unsupported file type. Upload a .csv, .tsv, .json or .jsonl file.")


def _parse_csv(text: str, tsv: bool) -> Table:
    delimiter = "\t" if tsv else ","
    if not tsv:
        try:
            delimiter = csv.Sniffer().sniff(text[:4096], delimiters=",;\t").delimiter
        except csv.Error:
            delimiter = ","
    reader = csv.reader(io.StringIO(text), delimiter=delimiter)
    try:
        header = next(reader)
    except StopIteration as e:
        raise DatasetError("The CSV file has no header row.") from e
    except csv.Error as e:
        raise DatasetError(f"Could not read the CSV header: {e}") from e
    columns = [h.strip() for h in header]
    if not any(columns):
        raise DatasetError("The CSV header row is empty.")
    blank = [i + 1 for i, c in enumerate(columns) if not c]
    if blank:
        raise DatasetError(f"Header has empty column names at position(s) {blank}.")
    dupes = sorted({c for c in columns if columns.count(c) > 1})
    if dupes:
        raise DatasetError(f"Duplicate column names: {', '.join(dupes)}.")

    rows: list[dict[str, str | None]] = []
    warnings: list[str] = []
    bad_width: list[int] = []
    try:
        for line_no, rec in enumerate(reader, start=2):
            if not any(cell.strip() for cell in rec):
                continue
            if len(rec) != len(columns):
                bad_width.append(line_no)
                continue
            rows.append({c: (v if v != "" else None) for c, v in zip(columns, rec, strict=True)})
            if len(rows) > MAX_ROWS:
                raise DatasetError(f"Too many rows. The limit is {MAX_ROWS}.")
    except csv.Error as e:
        raise DatasetError(f"CSV parsing failed: {e}") from e
    if bad_width:
        shown = ", ".join(map(str, bad_width[:10])) + ("…" if len(bad_width) > 10 else "")
        raise DatasetError(
            f"{len(bad_width)} row(s) have a different number of columns than the header (line {shown}). "
            "Check for unquoted commas or line breaks.",
            details=bad_width[:50],
        )
    if not rows:
        raise DatasetError("The CSV file has a header but no data rows.")
    return Table("csv", columns, rows, warnings)


def _rows_from_objects(objs: list, fmt: str) -> Table:
    if not objs:
        raise DatasetError("The file contains no records.")
    columns: list[str] = []
    rows: list[dict[str, str | None]] = []
    bad = []
    for i, o in enumerate(objs, start=1):
        if not isinstance(o, dict):
            bad.append(i)
            continue
        for k in o:
            if k not in columns:
                columns.append(str(k))
        rows.append({str(k): _cell(v) for k, v in o.items()})
    if bad:
        raise DatasetError(f"Record(s) {bad[:10]} are not JSON objects. Each record must be an object.")
    if len(rows) > MAX_ROWS:
        raise DatasetError(f"Too many rows. The limit is {MAX_ROWS}.")
    for r in rows:
        for c in columns:
            r.setdefault(c, None)
    return Table(fmt, columns, rows)


def _parse_json(text: str) -> Table:
    try:
        data = json.loads(text)
    except json.JSONDecodeError as e:
        raise DatasetError(f"Invalid JSON at line {e.lineno}, column {e.colno}: {e.msg}.") from e
    if isinstance(data, dict):
        lists = [k for k, v in data.items() if isinstance(v, list)]
        if len(lists) != 1:
            raise DatasetError(
                'JSON must be a list of objects, or an object with one list (e.g. {"items": [...]}).'
            )
        data = data[lists[0]]
    if not isinstance(data, list):
        raise DatasetError("JSON must be a list of objects.")
    return _rows_from_objects(data, "json")


def _parse_jsonl(text: str) -> Table:
    objs = []
    for n, line in enumerate(text.splitlines(), start=1):
        if not line.strip():
            continue
        try:
            objs.append(json.loads(line))
        except json.JSONDecodeError as e:
            raise DatasetError(f"Invalid JSON on line {n}: {e.msg}.") from e
    return _rows_from_objects(objs, "jsonl")


def suggest_mapping(columns: list[str]) -> dict:
    lower = {c.lower(): c for c in columns}

    def pick(hints: list[str], exclude: set[str]) -> str | None:
        for h in hints:
            if h in lower and lower[h] not in exclude:
                return lower[h]
        return None

    prompt = pick(PROMPT_HINTS, set())
    expected = pick(EXPECTED_HINTS, {prompt} if prompt else set())
    context = pick(CONTEXT_HINTS, {c for c in (prompt, expected) if c})
    used = {c for c in (prompt, expected, context) if c}
    return {
        "prompt": prompt,
        "expected": expected,
        "context": context,
        "metadata": [c for c in columns if c not in used],
    }


def apply_mapping(table: Table, mapping: Mapping) -> list[Item]:
    errors: list[str] = []
    for field_name in ("prompt", "expected", "context"):
        col = getattr(mapping, field_name)
        if col is not None and col not in table.columns:
            errors.append(f"Column '{col}' (mapped to {field_name}) does not exist.")
    for col in mapping.metadata:
        if col not in table.columns:
            errors.append(f"Metadata column '{col}' does not exist.")
    chosen = [c for c in (mapping.prompt, mapping.expected, mapping.context) if c]
    if len(chosen) != len(set(chosen)):
        errors.append("The same column is mapped to more than one field.")
    if errors:
        raise DatasetError("Column mapping is invalid.", errors)

    items: list[Item] = []
    empty_prompts: list[int] = []
    for i, row in enumerate(table.rows, start=1):
        prompt = (row.get(mapping.prompt) or "").strip()
        if not prompt:
            empty_prompts.append(i)
            continue
        items.append(
            Item(
                prompt=prompt,
                expected=(row.get(mapping.expected) or None) if mapping.expected else None,
                context=(row.get(mapping.context) or None) if mapping.context else None,
                metadata={c: row.get(c) for c in mapping.metadata},
            )
        )
    if empty_prompts:
        shown = ", ".join(map(str, empty_prompts[:10])) + ("…" if len(empty_prompts) > 10 else "")
        raise DatasetError(
            f"{len(empty_prompts)} row(s) have an empty prompt (record {shown}). Fill them in or remove them.",
            details=empty_prompts[:50],
        )
    return items


def checksum(items: list[Item]) -> str:
    """Stable hash of the dataset content (order-sensitive), recorded with every run."""
    payload = [
        {"prompt": it.prompt, "expected": it.expected, "context": it.context, "metadata": it.metadata}
        for it in items
    ]
    return hashlib.sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False).encode()).hexdigest()

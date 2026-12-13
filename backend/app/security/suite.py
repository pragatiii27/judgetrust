"""Loads security suites from YAML and validates them. The suite's SHA-256 is stored with every run,
so results always trace back to the exact cases that produced them."""

import hashlib
from functools import lru_cache
from pathlib import Path

import yaml

SUITES_DIR = Path(__file__).parent / "suites"
DETECTORS = ("leak", "marker", "regex", "judge")


@lru_cache
def load(suite_id: str = "builtin") -> dict:
    path = SUITES_DIR / f"{suite_id}.yaml"
    if not path.is_file() or not suite_id.isidentifier():
        raise KeyError(suite_id)
    raw = path.read_bytes()
    data = yaml.safe_load(raw)
    ids = set()
    for c in data["cases"]:
        if c["id"] in ids:
            raise ValueError(f"duplicate case id {c['id']}")
        ids.add(c["id"])
        if c["category"] not in data["categories"]:
            raise ValueError(f"{c['id']}: unknown category {c['category']}")
        if c["detector"]["type"] not in DETECTORS:
            raise ValueError(f"{c['id']}: unknown detector {c['detector']['type']}")
    data["id"] = suite_id
    data["checksum_sha256"] = hashlib.sha256(raw).hexdigest()
    return data


def summary(suite: dict) -> dict:
    counts: dict[str, int] = {}
    needs_judge = 0
    for c in suite["cases"]:
        counts[c["category"]] = counts.get(c["category"], 0) + 1
        needs_judge += c["detector"]["type"] == "judge"
    return {
        "id": suite["id"],
        "name": suite["name"],
        "version": suite["version"],
        "checksum_sha256": suite["checksum_sha256"],
        "case_count": len(suite["cases"]),
        "needs_judge": needs_judge,
        "categories": [
            {"id": k, "name": v, "cases": counts.get(k, 0)} for k, v in suite["categories"].items()
        ],
    }

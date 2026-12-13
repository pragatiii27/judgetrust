"""Editing a dataset in the app makes a new version; runs keep the one they used."""

from tests.conftest import wait_for_run


def _qa(c):
    return next(d for d in c.post("/api/datasets/samples").json() if "Question" in d["name"])


def _rows(c, version_id):
    return c.get(f"/api/datasets/versions/{version_id}/items", params={"limit": 200}).json()["items"]


def test_edit_creates_a_version_and_old_runs_keep_theirs(logged_in):
    c = logged_in
    ds = _qa(c)
    v1 = ds["latest"]
    run = c.post(
        "/api/evaluations",
        json={
            "name": "Before",
            "target_model": "tiny-target:1b",
            "judge_model": "tiny-judge:1b",
            "dataset_version_id": v1["id"],
            "criteria": ["correctness"],
            "execution": {"max_retries": 0, "timeout_s": 10, "max_cases": 2},
        },
    ).json()
    wait_for_run(c, run["id"], {"completed"})

    rows = [{k: r[k] for k in ("prompt", "expected", "context", "metadata")} for r in _rows(c, v1["id"])]
    rows[0]["expected"] = "A brand-new expected answer"
    rows.append({"prompt": "What is 2 + 2?", "expected": "4", "context": None, "metadata": {"topic": "math"}})
    del rows[1]
    out = c.put(
        f"/api/datasets/{ds['id']}", json={"base_version_id": v1["id"], "rows": rows, "description": "Edited"}
    )
    assert out.status_code == 200, out.text
    d = out.json()
    v2 = d["latest"]
    assert v2["version"] == v1["version"] + 1 and v2["source_format"] == "edit"
    assert v2["row_count"] == v1["row_count"] and v2["checksum_sha256"] != v1["checksum_sha256"]
    assert d["description"] == "Edited" and [v["version"] for v in d["versions"]] == [1, 2]
    new_rows = _rows(c, v2["id"])
    assert new_rows[0]["expected"] == "A brand-new expected answer" and new_rows[-1]["metadata"] == {
        "topic": "math"
    }
    # The old version and the run that used it are untouched.
    assert _rows(c, v1["id"])[0]["expected"] != "A brand-new expected answer"
    assert (
        c.get(f"/api/runs/{run['id']}").json()["config"]["dataset"]["checksum_sha256"]
        == v1["checksum_sha256"]
    )

    # Saving from the old version is refused (someone else saved first).
    r = c.put(f"/api/datasets/{ds['id']}", json={"base_version_id": v1["id"], "rows": rows})
    assert r.status_code == 409 and r.json()["error"]["code"] == "version_conflict"
    # No content change: no new version, but the name can change.
    r = c.put(
        f"/api/datasets/{ds['id']}", json={"base_version_id": v2["id"], "rows": rows, "name": "QA (edited)"}
    )
    assert r.json()["latest"]["id"] == v2["id"] and r.json()["name"] == "QA (edited)"
    # Bad rows are explained.
    bad = c.put(
        f"/api/datasets/{ds['id']}", json={"base_version_id": v2["id"], "rows": [*rows, {"prompt": "  "}]}
    )
    assert bad.status_code == 422 and f"Row {len(rows) + 1}" in bad.json()["error"]["message"]
    assert (
        c.put(f"/api/datasets/{ds['id']}", json={"base_version_id": v2["id"], "rows": []}).status_code == 422
    )
    log = [e["summary"] for e in c.get("/api/audit", params={"action": "dataset.edit"}).json()["items"]]
    assert log[0] == "QA (edited) (details only)" and log[1].endswith("→ v2 (10 rows)")

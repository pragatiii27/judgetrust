import json

import pytest

from app.datasets import parsing
from app.datasets.parsing import DatasetError, Mapping


def test_csv_with_bom_and_semicolons():
    raw = "﻿question;answer;topic\nWhat is 2+2?;4;math\nCapital of Peru?;Lima;geo\n".encode()
    t = parsing.parse_upload("d.csv", raw)
    assert t.columns == ["question", "answer", "topic"]
    assert t.rows[1]["answer"] == "Lima"
    assert parsing.suggest_mapping(t.columns) == {
        "prompt": "question",
        "expected": "answer",
        "context": None,
        "metadata": ["topic"],
    }


def test_csv_quoted_newlines_and_blank_lines():
    raw = b'prompt,expected\n"line one\nline two","a, b"\n\n"x",\n'
    t = parsing.parse_upload("d.csv", raw)
    assert len(t.rows) == 2
    assert t.rows[0]["prompt"] == "line one\nline two"
    assert t.rows[1]["expected"] is None  # empty cell -> None, not ""


def test_csv_ragged_rows_are_reported_with_line_numbers():
    with pytest.raises(DatasetError) as e:
        parsing.parse_upload("d.csv", b"prompt,expected\na,b\nc,d,e\n")
    assert "line 3" in e.value.message


@pytest.mark.parametrize(
    ("raw", "msg"),
    [
        (b"", "empty"),
        (b"prompt,prompt\na,b\n", "Duplicate column"),
        (b"prompt,expected\n", "no data rows"),
        ("prompt\n\xe9\n".encode("latin-1"), "UTF-8"),
    ],
)
def test_csv_errors(raw, msg):
    with pytest.raises(DatasetError) as e:
        parsing.parse_upload("d.csv", raw)
    assert msg in e.value.message


def test_json_list_object_and_jsonl():
    a = parsing.parse_upload("d.json", json.dumps([{"prompt": "p", "n": 3, "tags": ["x"]}]).encode())
    assert a.rows[0] == {"prompt": "p", "n": "3", "tags": '["x"]'}
    b = parsing.parse_upload("d.json", json.dumps({"items": [{"prompt": "p"}]}).encode())
    assert b.rows == [{"prompt": "p"}]
    c = parsing.parse_upload("d.jsonl", b'{"prompt": "a"}\n\n{"prompt": "b", "ctx": "c"}\n')
    assert c.columns == ["prompt", "ctx"] and c.rows[0]["ctx"] is None
    with pytest.raises(DatasetError, match="line 2"):
        parsing.parse_upload("d.jsonl", b'{"prompt": "a"}\n{bad\n')
    with pytest.raises(DatasetError, match="not JSON objects"):
        parsing.parse_upload("d.json", b"[1, 2]")
    with pytest.raises(DatasetError, match="Unsupported"):
        parsing.parse_upload("d.xlsx", b"x")


def test_mapping_validation():
    t = parsing.parse_upload("d.csv", b"q,a\nhello,1\n  ,2\n")
    with pytest.raises(DatasetError, match="empty prompt"):
        parsing.apply_mapping(t, Mapping(prompt="q", expected="a"))
    with pytest.raises(DatasetError, match="invalid") as e:
        parsing.apply_mapping(t, Mapping(prompt="q", expected="q"))
    assert "more than one field" in " ".join(e.value.details)
    with pytest.raises(DatasetError):
        parsing.apply_mapping(t, Mapping(prompt="nope"))


def test_checksum_is_stable_and_content_sensitive():
    items = [parsing.Item("a", "b", None, {"k": "v"})]
    assert parsing.checksum(items) == parsing.checksum([parsing.Item("a", "b", None, {"k": "v"})])
    assert parsing.checksum(items) != parsing.checksum([parsing.Item("a", "B", None, {"k": "v"})])


def test_dataset_api_flow(logged_in):
    c = logged_in
    csv_bytes = b"question,answer,context\nWhat is 2+2?,4,math facts\nSky colour?,blue,\n"
    r = c.post("/api/datasets/preview", files={"file": ("qa.csv", csv_bytes, "text/csv")})
    assert r.status_code == 200
    assert r.json()["suggested_mapping"]["prompt"] == "question"
    assert r.json()["row_count"] == 2

    mapping = {"prompt": "question", "expected": "answer", "context": "context", "metadata": []}
    r = c.post(
        "/api/datasets",
        files={"file": ("qa.csv", csv_bytes, "text/csv")},
        data={"name": "My QA", "mapping": json.dumps(mapping)},
    )
    assert r.status_code == 201, r.text
    ds = r.json()
    assert ds["latest"]["row_count"] == 2
    assert ds["latest"]["fields"] == ["prompt", "expected", "context"]
    assert len(ds["latest"]["checksum_sha256"]) == 64

    items = c.get(f"/api/datasets/versions/{ds['latest']['id']}/items").json()
    assert items["total"] == 2 and items["items"][1]["context"] is None

    bad = c.post(
        "/api/datasets",
        files={"file": ("qa.csv", b"a,b\n,1\n", "text/csv")},
        data={"name": "x", "mapping": json.dumps({"prompt": "a"})},
    )
    assert bad.status_code == 422
    assert bad.json()["error"]["code"] == "invalid_dataset"

    assert c.delete(f"/api/datasets/{ds['id']}").status_code == 204
    assert c.get(f"/api/datasets/{ds['id']}").status_code == 404


def test_samples_install_is_idempotent(logged_in):
    first = logged_in.post("/api/datasets/samples").json()
    second = logged_in.post("/api/datasets/samples").json()
    assert len(first) == len(second) == 3
    assert all(d["is_sample"] for d in first)
    rag = next(d for d in first if "RAG" in d["name"])
    assert rag["latest"]["fields"] == ["prompt", "expected", "context"]


def test_datasets_are_workspace_scoped(client):
    client.post("/api/auth/signup", json={"email": "a@x.com", "display_name": "A", "password": "password1"})
    ds = client.post("/api/datasets/samples").json()[0]
    client.post("/api/auth/logout")
    client.cookies.clear()
    client.post("/api/auth/signup", json={"email": "b@x.com", "display_name": "B", "password": "password1"})
    assert client.get(f"/api/datasets/{ds['id']}").status_code == 404
    assert client.get("/api/datasets").json() == []

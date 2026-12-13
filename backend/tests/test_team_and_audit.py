"""Labellers in a shared workspace, human-vs-human agreement, and the audit log."""

from tests.conftest import USER, wait_for_run

B = {"email": "bea@example.com", "display_name": "Bea", "password": "correct-horse-9"}
H = "x-judgetrust-workspace"


def _login(c, who):
    c.cookies.clear()
    r = c.post("/api/auth/login", json={"email": who["email"], "password": who["password"]})
    assert r.status_code == 200, r.text


def _label(c, rule, headers=None, strategy="random", limit=100):
    n = 0
    while n < limit:
        q = c.get("/api/reliability/queue", params={"strategy": strategy}, headers=headers).json()
        if not q["item"]:
            break
        item = q["item"]
        r = c.post(
            "/api/reliability/annotations",
            headers=headers,
            json={
                "test_case_id": item["test_case_id"],
                "criterion": item["criterion"]["id"],
                "verdict": rule(item),
            },
        )
        assert r.status_code == 201, r.text
        n += 1
    return n


def test_labeller_can_label_but_not_change_anything_else(client, fake):
    c = client
    assert c.post("/api/auth/signup", json=B).status_code == 201
    c.cookies.clear()
    assert c.post("/api/auth/signup", json=USER).status_code == 201  # Ada, the owner
    fake.judge_rule = lambda m: {
        "rationale": "r",
        "verdict": "fail" if "hexagon" in m or "train" in m else "pass",
    }
    vid = next(d for d in c.post("/api/datasets/samples").json() if "Question" in d["name"])["latest"]["id"]
    run = c.post(
        "/api/evaluations",
        json={
            "name": "QA",
            "target_model": "tiny-target:1b",
            "judge_model": "tiny-judge:1b",
            "dataset_version_id": vid,
            "criteria": ["correctness", "relevance"],
            "execution": {"max_retries": 0, "timeout_s": 10},
        },
    ).json()
    wait_for_run(c, run["id"], {"completed"})

    # Only an existing account can be added, and not yourself.
    assert c.post("/api/team/members", json={"email": "nobody@example.com"}).status_code == 404
    assert c.post("/api/team/members", json={"email": USER["email"]}).status_code == 422
    team = c.post("/api/team/members", json={"email": "BEA@example.com"}).json()
    assert [m["email"] for m in team["members"]] == ["bea@example.com"] and team["role"] == "owner"
    ws_id = team["workspace"]["id"]

    # Ada labels everything: fail on anything with a digit in the prompt.
    def ada(item):
        return "fail" if any(ch.isdigit() for ch in item["prompt"]) else "pass"

    assert _label(c, ada) == 20

    # Bea sees the workspace, and labels only what Ada labelled (overlap), slightly differently.
    _login(c, B)
    ms = c.get("/api/team/memberships").json()
    assert ms == [{"workspace_id": ws_id, "name": "Ada's workspace", "owner": "Ada", "role": "labeller"}]
    hdr = {H: ws_id}
    assert c.get("/api/team", headers=hdr).json()["role"] == "labeller"
    assert len(c.get("/api/runs?page=1&page_size=10", headers=hdr).json()["items"]) == 1
    # Without the header she's in her own (empty) workspace.
    assert c.get("/api/runs?page=1&page_size=10").json()["items"] == []
    flips = {"n": 0}

    def bea(item):
        v = ada(item)
        if item["criterion"]["id"] == "relevance" and flips["n"] < 3:
            flips["n"] += 1
            return "pass" if v == "fail" else "fail"
        return v

    assert _label(c, bea, headers=hdr, strategy="overlap") == 20

    # Read-only for everything else.
    for method, path, body in [
        ("POST", "/api/evaluations", {}),
        ("DELETE", f"/api/evaluations/{run['experiment_id']}", None),
        ("PUT", f"/api/runs/{run['id']}/baseline", {"is_baseline": True}),
        ("POST", "/api/datasets/samples", None),
        ("POST", "/api/team/members", {"email": USER["email"]}),
    ]:
        r = c.request(method, path, json=body, headers=hdr)
        assert r.status_code == 403 and r.json()["error"]["code"] == "labeller_read_only", (path, r.text)
    assert c.get("/api/audit", headers=hdr).status_code == 403
    # A workspace she isn't in looks like it doesn't exist.
    assert c.get("/api/team", headers={H: "not-a-real-id"}).status_code == 404
    # Appearance settings stay personal.
    assert c.patch("/api/settings", json={"theme": "light"}, headers=hdr).status_code == 200

    # Back to Ada: two people's agreement next to the judge's, on the same 20 items.
    _login(c, USER)
    t = c.get("/api/reliability/team").json()
    assert [p["name"] for p in t["labellers"]] == ["Ada", "Bea"]
    pair = t["pairs"][0]
    assert pair["n"] == 20 and pair["agreement"]["k"] == 17
    assert t["human_agreement"]["value"] == 17 / 20 and t["overlap_items"] == 20
    assert t["judge_agreement_same_items"]["n"] == 40  # the judge vs each person's label
    assert t["verdict"] in ("judge_like_humans", "judge_below_humans", "judge_above_humans")
    assert c.get("/api/settings").json().get("theme") != "light"

    # The audit log: who did what.
    log = c.get("/api/audit").json()["items"]
    actions = [e["action"] for e in log]
    assert "member.add" in actions and "evaluation.create" in actions and "auth.login" in actions
    bea_labels = [e for e in log if e["action"] == "label.create" and e["user_email"] == "bea@example.com"]
    assert len(bea_labels) == 20
    assert log[0]["at"] >= log[-1]["at"]  # newest first
    only = c.get("/api/audit", params={"action": "member"}).json()["items"]
    assert {e["action"] for e in only} == {"member.add"}
    csv = c.get("/api/audit.csv")
    assert csv.headers["content-type"].startswith("text/csv") and "Added a labeller" in csv.text

    # Removing Bea ends her access; her labels stay (they're hers, and the record matters).
    mid = c.get("/api/team").json()["members"][0]["member_id"]
    assert c.delete(f"/api/team/members/{mid}").status_code == 204
    _login(c, B)
    assert c.get("/api/team", headers=hdr).status_code == 404


def test_audit_records_tokens_and_deletes(logged_in):
    c = logged_in
    tok = c.post("/api/tokens", json={"name": "CI", "expires_in_days": 30}).json()
    c.delete(f"/api/tokens/{tok['id']}")
    ds = c.post("/api/datasets/samples").json()[0]
    c.delete(f"/api/datasets/{ds['id']}")
    log = c.get("/api/audit").json()["items"]
    acts = [e["action"] for e in log]
    assert acts[:4] == ["dataset.delete", "dataset.samples", "token.revoke", "token.create"]
    assert log[0]["summary"] == ds["name"] and log[3]["summary"].startswith("CI (jt_")
    assert all(tok["token"] not in e["summary"] for e in log)
    # A token-authenticated action is marked as such.
    tok2 = c.post("/api/tokens", json={"name": "CI2", "expires_in_days": 30}).json()["token"]
    c.cookies.clear()
    c.post("/api/datasets/samples", headers={"Authorization": f"Bearer {tok2}"})
    c.post("/api/auth/login", json={"email": "Ada@Example.com", "password": "correct-horse-9"})
    e = c.get("/api/audit").json()["items"][1]
    assert e["action"] == "dataset.samples" and e["via"] == "token"

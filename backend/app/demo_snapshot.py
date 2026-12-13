"""Records a read-only snapshot of a workspace for the public demo website.

    python -m app.cli snapshot [EMAIL] --out ../frontend/public/demo

It calls JudgeTrust's own API in-process (no server needed, nothing is sent anywhere) and saves the
responses the web app needs, plus the reports and exports as files. The demo site then shows these real
results without a backend. Nothing is invented: every number in the demo comes from this database.

Privacy: account emails are replaced, and nothing secret is recorded (no tokens, no activity log, no
labeller emails). Review the output before you publish it.
"""

import json
import shutil
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import delete, select

from app.core.config import get_settings
from app.core.db import SessionLocal
from app.models import JudgeReveal, User
from app.services import auth_service

DEMO_EMAIL = "owner@judgetrust.demo"
MAX_CASE_DETAILS = 400  # per snapshot; keeps the demo download small


class SnapshotError(Exception):
    pass


def key(path: str, params: dict | None = None) -> str:
    """The lookup key the demo site uses too: path plus sorted, non-empty parameters, not URL-encoded
    (so Python and the browser can't disagree about how to escape a character)."""
    p = {k: str(v) for k, v in (params or {}).items() if v not in (None, "")}
    return path + ("?" + "&".join(f"{k}={v}" for k, v in sorted(p.items())) if p else "")


class Recorder:
    def __init__(self, client, out: Path, user: User):  # noqa: ANN001
        self.c = client
        self.out = out
        self.user = user
        self.api: dict[str, dict] = {}
        self.collections: dict[str, list] = {}
        self.files: list[str] = []

    def _scrub(self, data):  # noqa: ANN001
        text = json.dumps(data, ensure_ascii=False)
        text = text.replace(self.user.email, DEMO_EMAIL)
        return json.loads(text)

    def get(self, path: str, params: dict | None = None, store: bool = True):  # noqa: ANN001
        r = self.c.get(path, params={k: v for k, v in (params or {}).items() if v not in (None, "")})
        body = self._scrub(r.json()) if r.content else None
        if store:
            self.api[key(path, params)] = {"status": r.status_code, "body": body}
        return body if r.status_code < 400 else None

    def stub(self, path: str, body, params: dict | None = None) -> None:  # noqa: ANN001
        self.api[key(path, params)] = {"status": 200, "body": body}

    def file(self, path: str) -> None:
        r = self.c.get(path)
        if r.status_code != 200:
            return
        dest = self.out / "files" / path.lstrip("/")
        dest.parent.mkdir(parents=True, exist_ok=True)
        content = r.content
        if dest.suffix in (".html", ".md", ".csv", ".json"):
            content = r.text.replace(self.user.email, DEMO_EMAIL).encode("utf-8")
        dest.write_bytes(content)
        self.files.append(path)

    def all_pages(self, path: str, page_size: int, params: dict | None = None) -> list:
        items, page = [], 1
        while True:
            body = self.get(path, {**(params or {}), "page": page, "page_size": page_size}, store=False)
            if not body:
                break
            items += body["items"]
            if len(items) >= body["total"] or not body["items"]:
                break
            page += 1
        return items


def record(email: str | None, out: Path, client=None) -> dict:  # noqa: ANN001
    from fastapi.testclient import TestClient

    from app.main import create_app

    settings = get_settings()
    started = datetime.now(UTC)
    with SessionLocal() as db:
        users = list(db.scalars(select(User)))
        if email:
            user = next((u for u in users if u.email == email.strip().lower()), None)
            if user is None:
                raise SnapshotError(f"No account with the email {email}.")
        elif len(users) == 1:
            user = users[0]
        else:
            emails = ", ".join(u.email for u in users) or "none yet"
            raise SnapshotError(
                f"Say which account to record: python -m app.cli snapshot EMAIL (accounts: {emails})"
            )
        token = auth_service.create_session(db, user, settings)
        db.expunge(user)

    # No `with`: the app's startup (job runner, recovery) must not run next to a real server.
    # A page that fails is recorded as failed, not allowed to stop the whole snapshot.
    c = client or TestClient(create_app(settings), raise_server_exceptions=False)
    c.cookies.set(settings.session_cookie_name, token)
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    rec = Recorder(c, out, user)
    try:
        _crawl(rec)
    finally:
        c.post("/api/auth/logout")
        # Opening a case shows its judge verdicts, which marks the user's later labels as "not blind".
        # This was only a recording, not a person looking, so undo those marks.
        with SessionLocal() as db:
            db.execute(
                delete(JudgeReveal).where(JudgeReveal.user_id == user.id, JudgeReveal.revealed_at >= started)
            )
            db.commit()

    meta = {
        "recorded_at": started.isoformat(),
        "app_version": rec.api.get("/api/ready", {}).get("body", {}).get("version"),
        "runs": len(rec.collections.get("/api/runs", [])),
        "files": len(rec.files),
        "failed": sorted(k for k, v in rec.api.items() if v["status"] >= 500),
    }
    payload = {"meta": meta, "api": rec.api, "collections": rec.collections}
    (out / "snapshot.json").write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    return meta


def _crawl(r: Recorder) -> None:
    me = r.get("/api/auth/me")
    if me is None:
        raise SnapshotError("Couldn't sign in to record the workspace.")
    r.get("/api/ready")
    for p in (
        "/api/overview",
        "/api/models/status",
        "/api/evaluations/criteria",
        "/api/datasets",
        "/api/reliability/scopes",
        "/api/security/runs",
        "/api/security/suites",
        "/api/security/tools",
        "/api/comparisons",
        "/api/adaptive",
        "/api/bias",
    ):
        r.get(p)
    # Personal or secret things are never recorded; the demo gets harmless stand-ins.
    r.stub("/api/auth/config", {"signup": False})
    r.stub("/api/runs/active", [])
    from app.schemas.settings import AppSettingsOut

    r.stub("/api/settings", AppSettingsOut().model_dump(mode="json"))  # defaults, not the owner's choices
    r.stub("/api/tokens", [])
    r.stub("/api/team/memberships", [])
    r.stub("/api/audit", {"items": [], "has_more": False})
    r.stub("/api/demo/seed", {"status": "idle", "lines": [], "started_at": None, "finished_at": None})
    r.stub(
        "/api/team",
        {
            "workspace": me["workspace"],
            "role": "owner",
            "owner": {"id": me["id"], "email": DEMO_EMAIL, "display_name": me["display_name"]},
            "members": [],
        },
    )

    # Lists are recorded whole; the demo site filters, sorts and pages them itself.
    runs = r.all_pages("/api/runs", 100)
    r.collections["/api/runs"] = runs
    r.collections["/api/evaluations"] = r.all_pages("/api/evaluations", 100)

    details = 0
    for run in runs:
        rid = run["id"]
        kind = run.get("kind") or "evaluation"
        for p in ("", "/metrics", "/logs") + (("/config",) if kind == "evaluation" else ()):
            r.get(f"/api/runs/{rid}{p}")
        r.get(f"/api/runs/{rid}/gate", {"min_pass_rate": 0.8})
        cases = r.all_pages(f"/api/runs/{rid}/cases", 200)
        r.collections[f"/api/runs/{rid}/cases"] = cases
        for case in cases:
            if details < MAX_CASE_DETAILS:
                r.get(f"/api/runs/{rid}/cases/{case['id']}")
                details += 1
        if kind == "evaluation" and run["status"] in ("completed", "failed", "cancelled", "interrupted"):
            for f in ("report.html", "report.md", "export.csv", "export.json"):
                r.file(f"/api/runs/{rid}/{f}")

    for s in r.api.get("/api/security/runs", {}).get("body") or []:
        r.get(f"/api/security/runs/{s['id']}")
        r.file(f"/api/security/runs/{s['id']}/report.html")
        r.file(f"/api/security/runs/{s['id']}/report.md")
    for cmp in r.api.get("/api/comparisons", {}).get("body") or []:
        r.get(f"/api/comparisons/{cmp['id']}")
        r.get(f"/api/comparisons/{cmp['id']}/config")
        r.file(f"/api/comparisons/{cmp['id']}/report.html")
        r.file(f"/api/comparisons/{cmp['id']}/report.md")
    for st in r.api.get("/api/adaptive", {}).get("body") or []:
        r.get(f"/api/adaptive/{st['id']}")
    for b in r.api.get("/api/bias", {}).get("body") or []:
        r.get(f"/api/bias/{b['id']}")

    for d in r.api.get("/api/datasets", {}).get("body") or []:
        r.get(f"/api/datasets/{d['id']}")
        if d.get("latest"):
            vid = d["latest"]["id"]
            r.collections[f"/api/datasets/versions/{vid}/items"] = _all_items(r, vid)

    # The Reliability Lab, for each judge (all criteria), as it opens by default.
    for sc in r.api.get("/api/reliability/scopes", {}).get("body") or []:
        scope = {"judge_model": sc["judge_model"]}
        r.get("/api/reliability/metrics", scope)
        r.get("/api/reliability/queue", {**scope, "mode": "label"})
        r.get("/api/reliability/consistency", scope)
        r.get("/api/reliability/team", scope)
        for kind in ("all", "false_pass", "false_fail"):
            r.get("/api/reliability/disagreements", {**scope, "kind": kind})


def _all_items(r: Recorder, vid: str) -> list:
    items, offset = [], 0
    while True:
        body = r.get(f"/api/datasets/versions/{vid}/items", {"offset": offset, "limit": 200}, store=False)
        if not body or not body["items"]:
            return items
        items += body["items"]
        offset += len(body["items"])
        if offset >= body["total"]:
            return items

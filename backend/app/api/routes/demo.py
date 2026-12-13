"""The "Add example data" button: runs the same seeding as `python -m app.demo`, for the logged-in user.

It works through this server's own API with the caller's session, so it can only fill the caller's
own workspace, and every result is a real call to their local Ollama models. One seeding at a time.
Progress lines are kept in memory (they're also visible as runs appear in the app).
"""

import threading
from collections.abc import Callable
from datetime import UTC, datetime

import httpx
from fastapi import APIRouter, Request

from app.api.deps import Ctx, SettingsDep
from app.core.errors import AppError
from app.demo import Demo, SeedError, seed
from app.services import audit_service

router = APIRouter(prefix="/api/demo", tags=["demo"])

MAX_LINES = 200
_lock = threading.Lock()
_state: dict = {"status": "idle", "user_id": None, "lines": [], "started_at": None, "finished_at": None}


def _default_client(base_url: str, cookie_name: str, token: str) -> httpx.Client:
    return httpx.Client(base_url=base_url, cookies={cookie_name: token}, timeout=120)


# Tests swap this for one that talks to the in-process app.
client_factory: Callable[[str, str, str], httpx.Client] = _default_client


def _own_url(request: Request) -> str:
    host, port = request.scope.get("server") or ("127.0.0.1", 8000)
    if host in ("0.0.0.0", "::", "", None):
        host = "127.0.0.1"
    return f"http://{host}:{port}"


def _public(user_id: str) -> dict:
    if _state["user_id"] != user_id:
        return {"status": "idle", "lines": [], "started_at": None, "finished_at": None}
    return {k: v for k, v in _state.items() if k != "user_id"} | {"lines": list(_state["lines"])}


def _log(line: str) -> None:
    with _lock:
        _state["lines"].append(line.strip("\n"))
        del _state["lines"][:-MAX_LINES]


def _run(client: httpx.Client, cases: int) -> None:
    status = "done"
    try:
        seed(Demo("", cases, wait=True, client=client, log=_log))
    except SeedError as e:
        _log(f"ERROR {e}")
        status = "failed"
    except Exception as e:  # noqa: BLE001 - report anything to the page instead of dying silently
        _log(f"ERROR unexpected problem: {e}")
        status = "failed"
    finally:
        client.close()
        with _lock:
            _state["status"] = status
            _state["finished_at"] = datetime.now(UTC).isoformat()


@router.get("/seed")
def seed_status(ctx: Ctx):
    with _lock:
        return _public(ctx.user.id)


@router.post("/seed", status_code=202)
def start_seed(request: Request, ctx: Ctx, settings: SettingsDep):
    token = request.cookies.get(settings.session_cookie_name)
    if not token:
        raise AppError(401, "not_authenticated", "Please log in.")
    with _lock:
        if _state["status"] == "running":
            raise AppError(409, "seed_running", "Example data is already being added. Wait for it to finish.")
        _state.update(
            status="running",
            user_id=ctx.user.id,
            lines=["Starting. This uses your own Ollama models, so every result is real."],
            started_at=datetime.now(UTC).isoformat(),
            finished_at=None,
        )
    client = client_factory(_own_url(request), settings.session_cookie_name, token)
    audit_service.log(ctx, "demo.seed", "Example data from your own models")
    threading.Thread(target=_run, args=(client, 5), daemon=True, name="demo-seed").start()
    with _lock:
        return _public(ctx.user.id)

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app import __version__
from app.api.deps import DbDep

router = APIRouter(prefix="/api", tags=["health"])


@router.get("/health")
def health(db: DbDep):
    """Liveness: the process answers and the database works. Used by Docker and load balancers."""
    db.execute(text("SELECT 1"))
    return {"status": "ok", "database": "ok"}


@router.get("/ready")
async def ready(request: Request, db: DbDep):
    """Readiness for monitoring: database, schema version, and whether Ollama answers.
    503 only when JudgeTrust itself can't work (database or schema); a missing Ollama is reported
    but not fatal, because the app still serves results, reports and labelling without it."""
    from app.migrations import current_revision, head_revision

    checks: dict = {"version": __version__}
    ok = True
    try:
        db.execute(text("SELECT 1"))
        checks["database"] = "ok"
        cur, head = current_revision(db), head_revision()
        checks["schema"] = "ok" if cur == head else f"needs upgrade ({cur} -> {head})"
        ok = cur == head
    except Exception as e:  # noqa: BLE001
        checks["database"] = f"error: {type(e).__name__}"
        ok = False
    try:
        st = await request.app.state.ollama.status()
        checks["ollama"] = "ok" if st.reachable else "unreachable"
    except Exception:  # noqa: BLE001
        checks["ollama"] = "unreachable"
    checks["status"] = "ok" if ok else "error"
    return JSONResponse(checks, status_code=200 if ok else 503)

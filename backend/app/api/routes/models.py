from fastapi import APIRouter, Request

from app.api.deps import CurrentUser
from app.schemas.models import OllamaStatus

router = APIRouter(prefix="/api/models", tags=["models"])


@router.get("/status", response_model=OllamaStatus)
async def ollama_status(request: Request, _user: CurrentUser):
    """Live check: contacts Ollama on every call. Nothing is cached or assumed."""
    return await request.app.state.ollama.status()

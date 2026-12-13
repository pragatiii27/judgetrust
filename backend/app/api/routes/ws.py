import asyncio
import contextlib

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.core.config import get_settings
from app.core.db import get_db
from app.services import auth_service

router = APIRouter()


@router.websocket("/api/ws")
async def events(websocket: WebSocket):
    """Live run events for the user's workspace. Authenticated by the same session cookie."""
    settings = websocket.app.dependency_overrides.get(get_settings, get_settings)()
    token = websocket.cookies.get(settings.session_cookie_name)
    db_gen = websocket.app.dependency_overrides.get(get_db, get_db)()
    db = next(db_gen)
    try:
        user = auth_service.user_for_token(db, token) if token else None
        if user is None:
            await websocket.close(code=4401)
            return
        from app.api.deps import resolve_workspace
        from app.core.errors import AppError

        try:
            ws_id = resolve_workspace(db, user, websocket.query_params.get("workspace"))[0].id
        except AppError:
            await websocket.close(code=4403)
            return
    finally:
        with contextlib.suppress(StopIteration):
            next(db_gen)
    await websocket.accept()
    bus = websocket.app.state.bus
    q = bus.subscribe(ws_id)
    try:
        await websocket.send_json({"type": "hello"})
        while True:
            try:
                event = await asyncio.wait_for(q.get(), timeout=25)
            except TimeoutError:
                event = {"type": "ping"}  # keeps proxies and the browser from closing an idle socket
            await websocket.send_json(event)
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        bus.unsubscribe(ws_id, q)

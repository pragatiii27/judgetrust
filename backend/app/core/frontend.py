"""Serves the built frontend in production mode, with a single-page-app fallback.

Hashed files under /assets are cached for a year; index.html is never cached, so a new build shows
up on the next reload. Paths are resolved and must stay inside the build folder.
"""

from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse

NO_CACHE = {"Cache-Control": "no-cache"}
IMMUTABLE = {"Cache-Control": "public, max-age=31536000, immutable"}


def mount_frontend(app: FastAPI, dist: Path) -> None:
    root = dist.resolve()
    index = root / "index.html"

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str, request: Request):
        if path == "api" or path.startswith(("api/", "docs", "openapi.json", "redoc")):
            raise HTTPException(404)
        if path:
            f = (root / path).resolve()
            if f.is_relative_to(root) and f.is_file():
                headers = IMMUTABLE if f.parent.name == "assets" else NO_CACHE
                return FileResponse(f, headers=headers)
            if "." in path.rsplit("/", 1)[-1]:
                raise HTTPException(404)  # a missing file, not an app page
        return FileResponse(index, headers=NO_CACHE)

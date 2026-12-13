from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import sessionmaker

from app import __version__
from app.adapters.ollama import OllamaClient
from app.api.routes import (
    adaptive,
    auth,
    bias,
    comparisons,
    datasets,
    demo,
    evaluations,
    health,
    models,
    overview,
    reliability,
    runs,
    security,
    settings,
    team,
    tokens,
    ws,
)
from app.core.config import Settings, get_settings
from app.core.errors import install_error_handlers
from app.core.events import EventBus
from app.core.logging import configure_logging
from app.core.origin import OriginCheck
from app.jobs.runner import Runner
from app.services.auth_service import LoginThrottle


def create_app(
    app_settings: Settings | None = None,
    session_factory: sessionmaker | None = None,
    ollama: OllamaClient | None = None,
    retry_backoff_s: float = 2.0,
) -> FastAPI:
    s = app_settings or get_settings()
    configure_logging(s.log_level, s.log_format)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if s.run_migrations_on_startup:
            from app.migrations import upgrade_to_head

            upgrade_to_head(s.database_url)
        if session_factory is None:
            from app.core.db import SessionLocal

            app.state.runner.sf = SessionLocal
        app.state.runner.recover()
        app.state.runner.start()
        yield
        await app.state.runner.stop()

    prod = s.environment == "production"
    # In production the interactive API docs are off: they're for development and only advertise the surface.
    app = FastAPI(
        title="JudgeTrust API",
        version=__version__,
        lifespan=lifespan,
        docs_url=None if prod else "/docs",
        redoc_url=None if prod else "/redoc",
        openapi_url=None if prod else "/openapi.json",
    )
    app.state.login_throttle = LoginThrottle(s.login_max_failures, s.login_window_s)
    app.state.ollama = ollama or OllamaClient(s.ollama_url, s.ollama_timeout_s)
    app.state.bus = EventBus()
    app.state.runner = Runner(
        session_factory, app.state.ollama, app.state.bus, retry_backoff_s=retry_backoff_s
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=s.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    # Added after CORS so it runs first (Starlette runs the last-added middleware outermost).
    app.add_middleware(OriginCheck, allowed=s.cors_origins)
    install_error_handlers(app)
    for r in (
        health.router,
        auth.router,
        models.router,
        settings.router,
        datasets.router,
        evaluations.router,
        runs.router,
        overview.router,
        comparisons.router,
        security.router,
        adaptive.router,
        bias.router,
        reliability.router,
        demo.router,
        tokens.router,
        team.router,
        ws.router,
    ):
        app.include_router(r)
    if dist := s.frontend_dir():
        from app.core.frontend import mount_frontend

        mount_frontend(app, dist)  # last, so every API route wins
    return app


app = create_app()

"""Application settings, loaded from environment variables or backend/.env."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", env_prefix="JT_", extra="ignore")

    app_name: str = "JudgeTrust"
    environment: str = "development"
    database_url: str = f"sqlite:///{(BACKEND_DIR / 'data' / 'judgetrust.db').as_posix()}"
    ollama_url: str = "http://127.0.0.1:11434"
    ollama_timeout_s: float = 5.0

    session_cookie_name: str = "jt_session"
    session_days: int = 14
    # Local dev runs over plain http. Set JT_COOKIE_SECURE=true behind https.
    cookie_secure: bool = False

    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]

    # Login throttling: max failed attempts per email inside the window.
    login_max_failures: int = 5
    login_window_s: int = 300

    run_migrations_on_startup: bool = True

    # Who may create an account through the web page.
    #   open       anyone who can reach the server (fine on your own PC)
    #   first_only only the very first account (the admin); then it closes. Good for a fresh server
    #   closed     nobody; the admin adds people with `python -m app.cli create-user`
    signup_mode: Literal["open", "first_only", "closed"] = "open"

    # Logs: "text" for people, "json" (one JSON object per line) for log collectors.
    log_format: Literal["text", "json"] = "text"
    log_level: str = "INFO"

    # Production mode: the backend also serves the built frontend (frontend/dist), so one process
    # and one port is the whole app. Leave empty to auto-detect; set to "off" to disable.
    frontend_dist: str = ""

    def frontend_dir(self) -> Path | None:
        if self.frontend_dist.lower() == "off":
            return None
        d = Path(self.frontend_dist) if self.frontend_dist else BACKEND_DIR.parent / "frontend" / "dist"
        return d if (d / "index.html").is_file() else None


@lru_cache
def get_settings() -> Settings:
    return Settings()

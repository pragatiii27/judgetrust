# JudgeTrust in one container: the backend serves the built frontend on port 8000.
# Ollama stays on the host (it needs your models and hardware); see docker-compose.yml.

# ---- 1. Build the frontend ----
FROM node:22-slim AS web
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-fund --no-audit
COPY frontend/ ./
RUN npm run build

# ---- 2. Runtime ----
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    JT_ENVIRONMENT=production \
    JT_DATABASE_URL=sqlite:////data/judgetrust.db \
    JT_OLLAMA_URL=http://host.docker.internal:11434 \
    JT_FRONTEND_DIST=/app/frontend/dist \
    JT_CORS_ORIGINS='["http://localhost:8000","http://127.0.0.1:8000"]'

WORKDIR /app/backend
COPY backend/pyproject.toml ./
COPY backend/app ./app
COPY backend/alembic ./alembic
COPY backend/alembic.ini ./
RUN pip install -e . && useradd --system --uid 10001 --home /app judgetrust \
    && mkdir -p /data && chown judgetrust /data
COPY cli /app/cli
COPY deploy/backup-loop.sh /app/deploy/backup-loop.sh
COPY --from=web /src/frontend/dist /app/frontend/dist

USER judgetrust
VOLUME ["/data"]
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/health',timeout=2).status==200 else 1)"
# One worker: the job runner lives in the server process and SQLite has one writer.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]

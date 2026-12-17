# syntax=docker/dockerfile:1.7
#
# DocLens single-image build.
#
# Stage 1 builds the React bundle. Stage 2 installs the Python backend with
# uv and copies the built frontend into place. The container does NOT run
# Ollama; point OLLAMA_HOST at the host (or the compose service).
#
# Build:  docker build -t doclens .
# Run:    docker run --rm -p 8765:8765 \
#             -e OLLAMA_HOST=host.docker.internal:11434 \
#             -v doclens-data:/data doclens
#
# Reviewers on Linux without host.docker.internal: use --network host or the
# docker-compose setup which wires an ollama service by name.

FROM node:24-bookworm-slim AS frontend
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build


FROM python:3.12-slim-bookworm AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_LINK_MODE=copy \
    UV_PROJECT_ENVIRONMENT=/opt/venv \
    PATH=/opt/venv/bin:/root/.local/bin:$PATH \
    DOCLENS_DATA_DIR=/data

RUN apt-get update \
 && apt-get install -y --no-install-recommends curl ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && curl -LsSf https://astral.sh/uv/install.sh | sh

WORKDIR /app
COPY backend/pyproject.toml backend/uv.lock ./backend/
RUN cd backend && uv sync --locked --no-dev

COPY backend/ ./backend/
COPY --from=frontend /app/frontend/dist ./frontend/dist

RUN useradd --system --home /app --shell /usr/sbin/nologin doclens \
 && mkdir -p /data \
 && chown -R doclens:doclens /app /data /opt/venv
USER doclens

EXPOSE 8765
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8765/', timeout=2).status==200 else 1)" || exit 1

CMD ["uv", "run", "--project", "backend", "--locked", "--no-dev", \
     "uvicorn", "app.main:app", "--app-dir", "backend", \
     "--host", "0.0.0.0", "--port", "8765", "--no-access-log"]

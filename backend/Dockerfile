# ── Evidentia backend image (multi-stage) ───────────────────────────────────────
FROM python:3.15-slim AS base
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /app

# ── Builder: install deps into a venv ────────────────────────────────────────
FROM base AS builder
RUN apt-get update && apt-get install -y --no-install-recommends build-essential \
    && rm -rf /var/lib/apt/lists/*
RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"
COPY pyproject.toml ./
# Install runtime deps (and dev for the CI/test image variant if BUILD_DEV=1).
# A stub `app` package lets the setuptools build backend resolve
# `packages.find = ["app*"]` while only pyproject.toml is present, so the
# dependency layer caches independently of source changes. No `|| true`: if the
# dependency install fails we want the build to fail loudly, not ship an image
# that's missing uvicorn/celery/etc.
ARG BUILD_DEV=0
RUN mkdir -p app && : > app/__init__.py \
    && pip install --upgrade pip setuptools wheel \
    && if [ "$BUILD_DEV" = "1" ]; then pip install ".[dev]"; else pip install "."; fi
COPY . .
# Re-link the real source as an editable install (dependencies already satisfied).
RUN pip install --no-deps -e .

# ── Runtime: minimal, non-root ───────────────────────────────────────────────
FROM base AS runtime
# Fixed UID/GID (shared with the worker image) so the non-root user owns the
# storage named-volumes consistently across services.
RUN apt-get update && apt-get install -y --no-install-recommends libpq5 \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd -r -g 10001 evidentia \
    && useradd -r -u 10001 -g evidentia -d /app evidentia \
    && mkdir -p /data/storage/evidence /data/storage/artifacts /data/storage/reports \
    && chown -R evidentia:evidentia /data/storage
COPY --from=builder /opt/venv /opt/venv
COPY --chown=evidentia:evidentia . /app
ENV PATH="/opt/venv/bin:$PATH"
USER evidentia
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=5s --retries=5 --start-period=20s \
    CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://localhost:8000/api/v1/health/live').status==200 else 1)"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]

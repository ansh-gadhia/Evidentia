# ── Evidentia worker image ───────────────────────────────────────────────────────
# Self-contained: installs the forensic toolchain so `docker compose up` works
# without pre-building the forensic-tools base. The same install steps are
# factored into docker/forensic-tools/Dockerfile for reuse/caching at scale.
#
# Build context is the REPO ROOT (see docker-compose.yml) so we can install the
# backend package and reuse its ORM models / config from the worker.
FROM python:3.12-slim AS runtime

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    DEBIAN_FRONTEND=noninteractive \
    # Volatility 3 creates its cache dir at IMPORT time from XDG_CACHE_HOME (or
    # ~/.cache). The worker runs non-root with HOME=/app (not writable at runtime),
    # so point the cache at the writable, persistent storage volume instead.
    XDG_CACHE_HOME=/data/storage/volatility-cache

# ── Forensic toolchain ───────────────────────────────────────────────────────
# Pre-seed so tshark/dumpcap does NOT install setuid-root (workers run non-root).
RUN echo "wireshark-common wireshark-common/install-setuid boolean false" | debconf-set-selections \
    && apt-get update && apt-get install -y --no-install-recommends \
        tshark \
        sleuthkit \
        ewf-tools \
        yara \
        libpq5 \
        ca-certificates \
        # libmagic backend for python-magic (malware engine type identification)
        libmagic1 \
        # WeasyPrint (PDF reporting) runtime libraries
        libpango-1.0-0 \
        libpangocairo-1.0-0 \
        libgdk-pixbuf-2.0-0 \
        libcairo2 \
        libffi8 \
        fonts-dejavu-core \
        shared-mime-info \
    && rm -rf /var/lib/apt/lists/*

# ── Python environment ───────────────────────────────────────────────────────
RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"
# Pin volatility3 to a known-good, tested version. A bare ">=" range lets Docker
# cache whatever was latest at first build (which may be a broken release), and the
# cached layer is never re-resolved on rebuild. The exact pin makes the toolchain
# reproducible AND busts the cache when bumped. (The real import/permission check
# runs as the non-root user further down, since the build itself runs as root.)
RUN pip install --upgrade pip setuptools wheel \
    && pip install "volatility3==2.28.0"

# ── capa (capability detection → MITRE ATT&CK) ────────────────────────────────
# The standalone release is a self-contained binary that BUNDLES its rule set and
# signatures, so it runs out of the box (the pip package ships no rules). Pinned;
# `capa --version` fails the build if the download/binary is broken. The worker's
# malware module shells out to `capa` when a scan opts into capabilities.
RUN python -c "import urllib.request, zipfile; urllib.request.urlretrieve('https://github.com/mandiant/capa/releases/download/v9.4.0/capa-v9.4.0-linux.zip', '/tmp/capa.zip'); zipfile.ZipFile('/tmp/capa.zip').extractall('/usr/local/bin/')" \
    && chmod +x /usr/local/bin/capa \
    && rm -f /tmp/capa.zip \
    && capa --version

# Reuse backend models/config: install the backend package.
COPY backend /srv/backend
RUN pip install /srv/backend

# Worker code + deps. Copy the full source first: the editable install lists
# explicit packages (tasks/analyzers/reporting), which must exist at install time.
WORKDIR /app
COPY worker /app
RUN pip install -e .

# ── Non-root, capability-dropped runtime (see SecurityGuide.md) ───────────────
# Fixed UID/GID (shared with the backend image) so storage volume ownership is
# consistent across services.
RUN groupadd -r -g 10001 evidentia \
    && useradd -r -u 10001 -g evidentia -d /app evidentia \
    && mkdir -p /data/storage/evidence /data/storage/artifacts /data/storage/reports \
               /data/storage/yara-rules /data/storage/volatility-cache \
    && chown -R evidentia:evidentia /data/storage /app
USER evidentia

# Validate as the RUNTIME user: this exercises the exact import + cache-dir creation
# (XDG_CACHE_HOME) that failed before, so a mis-permissioned image fails the build.
RUN vol --help >/dev/null

CMD ["celery", "-A", "celery_app.celery", "worker", "--loglevel=info", "--concurrency=2"]

# ── Evidentia forensic-tools base image ──────────────────────────────────────────
# A reusable base bundling the forensic toolchain, so the worker image (and any
# future analysis images) build fast from a cached layer instead of reinstalling
# tools each time. Build & tag once:
#
#   docker build -t evidentia/forensic-tools:latest docker/forensic-tools
#
# Then a worker image can `FROM evidentia/forensic-tools:latest`. The committed
# worker/Dockerfile is currently self-contained (same steps) so `docker compose
# up` works without this pre-build; switch its FROM to this image at scale.
FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    DEBIAN_FRONTEND=noninteractive

# dumpcap must NOT be setuid-root: workers run unprivileged.
RUN echo "wireshark-common wireshark-common/install-setuid boolean false" | debconf-set-selections \
    && apt-get update && apt-get install -y --no-install-recommends \
        tshark \
        sleuthkit \
        ewf-tools \
        yara \
        ca-certificates \
        libpq5 \
    && rm -rf /var/lib/apt/lists/*

RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"
RUN pip install --no-cache-dir --upgrade pip \
    && pip install --no-cache-dir "volatility3==2.28.0" "yara-python>=4.5"

# Sanity check that every tool actually resolves AND imports — fail the build if not.
RUN tshark --version >/dev/null && fls -V >/dev/null && ewfexport -V >/dev/null \
    && yara --version >/dev/null && vol --help >/dev/null

LABEL org.opencontainers.image.title="evidentia-forensic-tools" \
      org.opencontainers.image.description="TSK + Volatility 3 + TShark + YARA base"

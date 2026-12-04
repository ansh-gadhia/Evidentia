"""Memory forensics tasks (Volatility 3)."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess  # noqa: S404 - runs the volatility CLI with an argv list, shell=False
import uuid
from pathlib import Path

from app.core.config import settings
from app.core.database import SessionLocal
from app.models.evidence import Evidence

from analyzers.volatility_analyzer import VolatilityAnalyzer
from celery_app import celery
from tasks._runner import run_analysis

# A volatility plugin path: "windows.pslist.PsList", "linux.bash.Bash", "timeliner.Timeliner"…
_PLUGIN_RE = re.compile(r"^[a-z][a-z0-9_]*(\.[A-Za-z0-9_]+){1,4}$")
_ROW_CAP = 5000


@celery.task(name="tasks.memory.run", bind=False)
def run(job_id: str) -> dict:
    return run_analysis(job_id, VolatilityAnalyzer)


@celery.task(name="tasks.memory.run_plugin", bind=False)
def run_plugin(evidence_id: str, plugin: str, pid: int | None = None) -> dict:
    """Run ANY Volatility 3 plugin on demand against a memory image and return its
    rows — this exposes the full plugin set, not just the analyzed sweep.

    argv list + shell=False; the plugin name is format-validated.
    """
    if not plugin or not _PLUGIN_RE.match(plugin):
        return {"error": "invalid plugin name", "rows": [], "total": 0}
    db = SessionLocal()
    try:
        ev = db.get(Evidence, uuid.UUID(evidence_id))
        if ev is None or not ev.storage_uri:
            return {"error": "evidence not found", "rows": [], "total": 0}
        image = str(Path(ev.storage_uri))
    finally:
        db.close()

    vol = shutil.which(settings.VOLATILITY_BIN) or settings.VOLATILITY_BIN
    argv = [vol, "-q", "-r", "json", "-f", image, plugin]
    if pid is not None:
        argv += ["--pid", str(int(pid))]
    # Reuse the persistent Volatility symbol cache so repeated on-demand plugin runs
    # on the same image don't re-resolve (or re-download) kernel symbols each time.
    env = dict(os.environ)
    try:
        Path(settings.VOLATILITY_CACHE_DIR).mkdir(parents=True, exist_ok=True)
        env["XDG_CACHE_HOME"] = settings.VOLATILITY_CACHE_DIR
    except OSError:
        pass
    try:
        proc = subprocess.run(  # noqa: S603
            argv, capture_output=True, text=True,
            timeout=settings.ANALYSIS_JOB_TIMEOUT, shell=False, check=False, env=env,
        )
    except subprocess.TimeoutExpired:
        return {"error": f"{plugin} timed out", "rows": [], "total": 0}
    if proc.returncode != 0:
        return {"error": (proc.stderr or "plugin failed").strip()[:2000], "rows": [], "total": 0}
    try:
        rows = json.loads(proc.stdout) if proc.stdout.strip() else []
    except json.JSONDecodeError:
        return {"error": "could not parse plugin output", "rows": [], "total": 0}
    return {"rows": rows[:_ROW_CAP], "total": len(rows), "truncated": len(rows) > _ROW_CAP}

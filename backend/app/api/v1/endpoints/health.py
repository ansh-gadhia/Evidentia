"""Liveness and readiness probes."""

from __future__ import annotations

import redis
from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app import __version__
from app.core.config import settings
from app.core.database import get_db

router = APIRouter()


@router.get("/live", summary="Liveness probe")
def live() -> dict[str, str]:
    """Process is up. Does not check dependencies."""
    return {"status": "ok"}


@router.get("/ready", summary="Readiness probe")
def ready(db: Session = Depends(get_db)) -> dict[str, object]:
    """Checks that PostgreSQL and Redis are reachable."""
    checks: dict[str, str] = {}
    try:
        db.execute(text("SELECT 1"))
        checks["database"] = "ok"
    except Exception as exc:  # noqa: BLE001
        checks["database"] = f"error: {exc}"
    try:
        client = redis.from_url(f"{settings.redis_url}/0", socket_connect_timeout=2)
        client.ping()
        checks["redis"] = "ok"
    except Exception as exc:  # noqa: BLE001
        checks["redis"] = f"error: {exc}"

    healthy = all(v == "ok" for v in checks.values())
    return {"status": "ok" if healthy else "degraded", "version": __version__, "checks": checks}

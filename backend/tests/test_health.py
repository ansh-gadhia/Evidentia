"""Health endpoint tests."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import app


def test_liveness_no_db() -> None:
    # Liveness must not touch the DB, so it runs without any fixtures.
    with TestClient(app) as client:
        resp = client.get("/api/v1/health/live")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}


def test_version_endpoint() -> None:
    with TestClient(app) as client:
        resp = client.get("/version")
    assert resp.status_code == 200
    assert resp.json()["name"]

"""Authentication flow tests (DB-backed)."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.models.user import User


def test_login_success_returns_tokens(client: TestClient, superuser: User) -> None:
    resp = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@test.local", "password": "Sup3rSecret!"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["token_type"] == "bearer"
    assert body["access_token"] and body["refresh_token"]


def test_login_wrong_password_rejected(client: TestClient, superuser: User) -> None:
    resp = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@test.local", "password": "wrong"},
    )
    assert resp.status_code == 401
    assert resp.headers["content-type"].startswith("application/problem+json")


def test_me_requires_auth(client: TestClient) -> None:
    assert client.get("/api/v1/auth/me").status_code == 401


def test_login_then_me(client: TestClient, superuser: User) -> None:
    token = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@test.local", "password": "Sup3rSecret!"},
    ).json()["access_token"]
    resp = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert resp.status_code == 200
    assert resp.json()["email"] == "admin@test.local"

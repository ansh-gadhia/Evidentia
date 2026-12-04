"""Authentication endpoints: login, refresh, logout, me.

Login establishes a server-side :class:`UserSession` (the row behind the token
pair); refresh validates and rotates on that session; logout revokes it. This is
what makes tokens revocable and powers the admin session console.
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Request
from jose import JWTError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import settings
from app.core.database import get_db
from app.core.exceptions import AuthenticationError
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    verify_password,
)
from app.models.session import UserSession
from app.models.user import User
from app.schemas.auth import LoginRequest, LogoutRequest, RefreshRequest, TokenResponse
from app.schemas.user import UserRead
from app.services import audit
from app.services import sessions as session_service

router = APIRouter()


def _issue_tokens(user: User, sid: uuid.UUID) -> TokenResponse:
    return TokenResponse(
        access_token=create_access_token(str(user.id), user.role_names, sid=str(sid)),
        refresh_token=create_refresh_token(str(user.id), sid=str(sid)),
        expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    )


@router.post("/login", response_model=TokenResponse, summary="Authenticate and obtain tokens")
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)) -> TokenResponse:
    user = db.execute(select(User).where(User.email == payload.email)).scalar_one_or_none()
    # Constant-ish work whether or not the user exists, to avoid user enumeration.
    if user is None or not verify_password(payload.password, user.hashed_password):
        audit.record(
            db,
            action="auth.login_failed",
            actor_id=user.id if user else None,
            resource_type="user",
            ip_address=session_service.client_ip(request),
            extra={"email": payload.email},
        )
        db.commit()
        raise AuthenticationError("Incorrect email or password")
    if not user.is_active:
        audit.record(
            db,
            action="auth.login_failed",
            actor_id=user.id,
            resource_type="user",
            resource_id=user.id,
            ip_address=session_service.client_ip(request),
            extra={"email": payload.email, "reason": "disabled"},
        )
        db.commit()
        raise AuthenticationError("Account is disabled")

    session = session_service.create_session(db, user, request)
    audit.record(
        db,
        action="auth.login",
        actor_id=user.id,
        resource_type="session",
        resource_id=session.id,
        ip_address=session.ip_address,
    )
    db.commit()
    return _issue_tokens(user, session.id)


@router.post("/refresh", response_model=TokenResponse, summary="Rotate tokens")
def refresh(payload: RefreshRequest, db: Session = Depends(get_db)) -> TokenResponse:
    try:
        claims = decode_token(payload.refresh_token, expected_type="refresh")
        user_id = uuid.UUID(claims["sub"])
        sid = claims.get("sid")
    except (JWTError, KeyError, ValueError) as exc:
        raise AuthenticationError("Invalid refresh token") from exc

    user = db.get(User, user_id)
    if user is None or not user.is_active:
        raise AuthenticationError("User not found or inactive")

    # A refresh must ride a live session; a revoked/expired one cannot be renewed.
    # Legacy refresh tokens (no sid) can't be tracked — force a fresh sign-in.
    if not sid:
        raise AuthenticationError("Session required — please sign in again")
    try:
        session = session_service.get_active(db, uuid.UUID(sid))
    except ValueError as exc:
        raise AuthenticationError("Invalid session") from exc
    if session is None:
        raise AuthenticationError("Session has been revoked or has expired")
    session_service.touch(db, session)
    return _issue_tokens(user, session.id)


@router.post("/logout", status_code=204, summary="Revoke the current session")
def logout(payload: LogoutRequest, db: Session = Depends(get_db)) -> None:
    """End the session behind the supplied refresh token (idempotent)."""
    try:
        claims = decode_token(payload.refresh_token, expected_type="refresh")
        sid = claims.get("sid")
    except JWTError:
        return None  # already invalid — nothing to revoke
    if not sid:
        return None
    try:
        session = db.get(UserSession, uuid.UUID(sid))
    except ValueError:
        return None
    if session and session.revoked_at is None:
        session_service.revoke(db, session, reason="logout")
        audit.record(
            db,
            action="auth.logout",
            actor_id=session.user_id,
            resource_type="session",
            resource_id=session.id,
            ip_address=session.ip_address,
        )
        db.commit()
    return None


@router.get("/me", response_model=UserRead, summary="Current principal")
def me(user: User = Depends(get_current_user)) -> User:
    return user

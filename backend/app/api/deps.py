"""Shared FastAPI dependencies: DB session, current principal, RBAC guards."""

from __future__ import annotations

import uuid
from collections.abc import Callable

from fastapi import Depends
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.exceptions import AuthenticationError, PermissionDeniedError
from app.core.permissions import permission_granted
from app.core.security import decode_token
from app.models.user import User
from app.services import sessions as session_service

oauth2_scheme = OAuth2PasswordBearer(tokenUrl=f"{settings.API_V1_PREFIX}/auth/login")

__all__ = [
    "get_db",
    "get_current_user",
    "current_session_id",
    "require_role",
    "require_permission",
    "require_superuser",
    "has_permission",
]


def get_current_user(
    token: str = Depends(oauth2_scheme),
    db: Session = Depends(get_db),
) -> User:
    try:
        payload = decode_token(token, expected_type="access")
        user_id = uuid.UUID(payload["sub"])
    except (JWTError, KeyError, ValueError) as exc:
        raise AuthenticationError("Invalid or expired token") from exc

    user = db.get(User, user_id)
    if user is None or not user.is_active:
        raise AuthenticationError("User not found or inactive")

    # Enforce the server-side session: a revoked/expired session invalidates its
    # tokens on the next request. Tokens minted before sessions existed carry no
    # `sid` and are allowed through (they expire quickly on their own).
    sid = payload.get("sid")
    if sid:
        try:
            session = session_service.get_active(db, uuid.UUID(sid))
        except ValueError as exc:
            raise AuthenticationError("Invalid session") from exc
        if session is None:
            raise AuthenticationError("Session has been revoked or has expired")
        session_service.touch(db, session)
    return user


def current_session_id(token: str = Depends(oauth2_scheme)) -> uuid.UUID | None:
    """The caller's session id (``sid``) from the access token, if present."""
    try:
        sid = decode_token(token, expected_type="access").get("sid")
        return uuid.UUID(sid) if sid else None
    except (JWTError, ValueError):
        return None


def require_role(*allowed: str) -> Callable[[User], User]:
    """Dependency factory enforcing that the principal holds one of ``allowed`` roles."""

    def _guard(user: User = Depends(get_current_user)) -> User:
        if user.is_superuser:
            return user
        if not set(allowed) & set(user.role_names):
            raise PermissionDeniedError(
                f"Requires one of roles: {', '.join(allowed)}"
            )
        return user

    return _guard


def has_permission(user: User, *needed: str) -> bool:
    """True if the user holds *every* required permission (wildcard-aware)."""
    granted = user.permissions
    return all(permission_granted(granted, perm) for perm in needed)


def require_permission(*needed: str) -> Callable[[User], User]:
    """Dependency factory enforcing fine-grained permissions on an endpoint.

    The principal must hold every permission in ``needed`` (honouring ``*`` and
    ``resource:*`` wildcards). Prefer this over :func:`require_role` for new
    endpoints so authorization tracks capabilities, not role labels.
    """

    def _guard(user: User = Depends(get_current_user)) -> User:
        if not has_permission(user, *needed):
            raise PermissionDeniedError(
                f"Requires permission(s): {', '.join(needed)}"
            )
        return user

    return _guard


def require_superuser(user: User = Depends(get_current_user)) -> User:
    if not user.is_admin:
        raise PermissionDeniedError("Administrator privileges required")
    return user

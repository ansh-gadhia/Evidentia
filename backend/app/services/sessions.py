"""Login-session lifecycle: create on login, touch on activity, revoke, classify.

Centralizes everything the auth layer and the admin session console need so the
status vocabulary (active / inactive / logged-out / revoked / expired) is defined
in exactly one place.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

from fastapi import Request
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.session import UserSession
from app.models.user import User


def client_ip(request: Request) -> str | None:
    """Best-effort source IP. Behind Nginx the peer is the proxy, so prefer the
    first hop of X-Forwarded-For (the original client)."""
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip() or None
    return request.client.host if request.client else None


def user_agent(request: Request) -> str | None:
    ua = request.headers.get("user-agent")
    return ua[:512] if ua else None


def describe_device(ua: str | None) -> str:
    """A short, human 'Browser on OS' label parsed from the User-Agent (no deps)."""
    if not ua:
        return "Unknown device"
    s = ua.lower()
    browser = next(
        (
            name
            for token, name in (
                ("edg/", "Edge"),
                ("opr/", "Opera"),
                ("chrome/", "Chrome"),
                ("firefox/", "Firefox"),
                ("safari/", "Safari"),
                ("curl/", "curl"),
                ("python", "Python client"),
            )
            if token in s
        ),
        "Unknown browser",
    )
    os_name = next(
        (
            name
            for token, name in (
                ("windows", "Windows"),
                ("android", "Android"),
                ("iphone", "iOS"),
                ("ipad", "iPadOS"),
                ("mac os", "macOS"),
                ("linux", "Linux"),
            )
            if token in s
        ),
        None,
    )
    return f"{browser} on {os_name}" if os_name else browser


def create_session(db: Session, user: User, request: Request) -> UserSession:
    now = datetime.now(UTC)
    session = UserSession(
        user_id=user.id,
        ip_address=client_ip(request),
        user_agent=user_agent(request),
        last_seen_at=now,
        expires_at=now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
    )
    db.add(session)
    db.flush()
    return session


def get_active(db: Session, sid: uuid.UUID) -> UserSession | None:
    """Return the session iff it exists and is still usable (not revoked/expired)."""
    session = db.get(UserSession, sid)
    if session is None or session.revoked_at is not None:
        return None
    if session.expires_at <= datetime.now(UTC):
        return None
    return session


def touch(db: Session, session: UserSession) -> None:
    """Advance last-seen, throttled to at most one write per TOUCH window."""
    now = datetime.now(UTC)
    last = session.last_seen_at
    if last.tzinfo is None:
        last = last.replace(tzinfo=UTC)
    if (now - last).total_seconds() >= settings.SESSION_TOUCH_SECONDS:
        session.last_seen_at = now
        db.commit()


def revoke(db: Session, session: UserSession, reason: str) -> None:
    if session.revoked_at is None:
        session.revoked_at = datetime.now(UTC)
        session.revoked_reason = reason


def revoke_all_for_user(db: Session, user_id: uuid.UUID, reason: str, exclude: uuid.UUID | None = None) -> int:
    """Revoke every live session for a user. Returns the count revoked."""
    now = datetime.now(UTC)
    q = db.query(UserSession).filter(
        UserSession.user_id == user_id, UserSession.revoked_at.is_(None)
    )
    if exclude is not None:
        q = q.filter(UserSession.id != exclude)
    n = 0
    for s in q:
        s.revoked_at = now
        s.revoked_reason = reason
        n += 1
    return n


def status_of(session: UserSession) -> str:
    """One of: active | inactive | logged_out | revoked | expired."""
    if session.revoked_at is not None:
        return "logged_out" if session.revoked_reason == "logout" else "revoked"
    now = datetime.now(UTC)
    expires = session.expires_at
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=UTC)
    if expires <= now:
        return "expired"
    last = session.last_seen_at
    if last.tzinfo is None:
        last = last.replace(tzinfo=UTC)
    if (now - last) <= timedelta(minutes=settings.SESSION_IDLE_MINUTES):
        return "active"
    return "inactive"

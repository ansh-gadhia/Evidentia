"""Login sessions & login log — the admin session-management console.

Admins (``session:manage``) see and revoke every user's sessions and read the
login log; any authenticated user can see and end their own sessions.
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import current_session_id, get_current_user, has_permission, require_permission
from app.core.database import get_db
from app.core.exceptions import NotFoundError
from app.models.audit import AuditLog
from app.models.session import UserSession
from app.models.user import User
from app.schemas.session import LoginEvent, RevokeUserSessionsRequest, SessionRead
from app.services import audit
from app.services import sessions as session_service

router = APIRouter(prefix="/sessions", tags=["sessions"])


def _serialize(session: UserSession, current_sid: uuid.UUID | None) -> SessionRead:
    return SessionRead(
        id=session.id,
        user_id=session.user_id,
        user_email=session.user.email if session.user else "—",
        user_name=session.user.full_name if session.user else None,
        ip_address=session.ip_address,
        user_agent=session.user_agent,
        device=session_service.describe_device(session.user_agent),
        status=session_service.status_of(session),
        is_current=current_sid is not None and session.id == current_sid,
        created_at=session.created_at,
        last_seen_at=session.last_seen_at,
        expires_at=session.expires_at,
        revoked_at=session.revoked_at,
        revoked_reason=session.revoked_reason,
    )


@router.get("", response_model=list[SessionRead], summary="List login sessions (admin)")
def list_sessions(
    user_id: uuid.UUID | None = Query(default=None, description="Filter to one user"),
    active_only: bool = Query(default=False, description="Only live (non-revoked/expired) sessions"),
    limit: int = Query(default=200, le=1000),
    db: Session = Depends(get_db),
    user: User = Depends(require_permission("session:manage")),
    current_sid: uuid.UUID | None = Depends(current_session_id),
) -> list[SessionRead]:
    stmt = select(UserSession).order_by(UserSession.created_at.desc())
    if user_id:
        stmt = stmt.where(UserSession.user_id == user_id)
    rows = list(db.execute(stmt.limit(limit)).scalars())
    out = [_serialize(s, current_sid) for s in rows]
    if active_only:
        out = [s for s in out if s.status == "active" or s.status == "inactive"]
    return out


@router.get("/me", response_model=list[SessionRead], summary="My own login sessions")
def my_sessions(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
    current_sid: uuid.UUID | None = Depends(current_session_id),
) -> list[SessionRead]:
    rows = list(
        db.execute(
            select(UserSession)
            .where(UserSession.user_id == user.id)
            .order_by(UserSession.created_at.desc())
        ).scalars()
    )
    return [_serialize(s, current_sid) for s in rows]


@router.get("/login-events", response_model=list[LoginEvent], summary="Login log (admin)")
def login_events(
    limit: int = Query(default=200, le=1000),
    failed_only: bool = Query(default=False),
    db: Session = Depends(get_db),
    user: User = Depends(require_permission("session:manage")),
) -> list[LoginEvent]:
    """Chronological sign-in log — successful and failed attempts, from the audit trail."""
    actions = ["auth.login_failed"] if failed_only else ["auth.login", "auth.login_failed"]
    rows = db.execute(
        select(AuditLog)
        .where(AuditLog.action.in_(actions))
        .order_by(AuditLog.created_at.desc())
        .limit(limit)
    ).scalars()
    events: list[LoginEvent] = []
    for r in rows:
        success = r.action == "auth.login"
        events.append(
            LoginEvent(
                timestamp=r.created_at,
                action=r.action,
                success=success,
                email=(r.extra or {}).get("email"),
                user_id=r.actor_id,
                ip_address=r.ip_address,
            )
        )
    return events


@router.post("/{session_id}/revoke", response_model=SessionRead, summary="Revoke a session")
def revoke_session(
    session_id: uuid.UUID,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
    current_sid: uuid.UUID | None = Depends(current_session_id),
) -> SessionRead:
    """End a session. Admins may revoke anyone's; a user may revoke their own."""
    session = db.get(UserSession, session_id)
    if session is None:
        raise NotFoundError("Session not found")
    is_owner = session.user_id == user.id
    if not is_owner and not has_permission(user, "session:manage"):
        # Hide existence of other users' sessions from non-admins.
        raise NotFoundError("Session not found")

    if session.revoked_at is None:
        reason = "logout" if session.id == current_sid else "admin"
        session_service.revoke(db, session, reason=reason)
        audit.record(
            db,
            action="session.revoked",
            actor_id=user.id,
            resource_type="session",
            resource_id=session.id,
            ip_address=session.ip_address,
            extra={"target_user": str(session.user_id), "reason": reason},
        )
        db.commit()
        db.refresh(session)
    return _serialize(session, current_sid)


@router.post("/revoke-all", summary="Revoke all of a user's sessions (admin)")
def revoke_all(
    payload: RevokeUserSessionsRequest,
    db: Session = Depends(get_db),
    user: User = Depends(require_permission("session:manage")),
    current_sid: uuid.UUID | None = Depends(current_session_id),
) -> dict:
    """Force-log-out a user everywhere. The admin's own current session is spared
    so an admin revoking their own account isn't immediately kicked mid-action."""
    target = db.get(User, payload.user_id)
    if target is None:
        raise NotFoundError("User not found")
    n = session_service.revoke_all_for_user(
        db, payload.user_id, reason="admin", exclude=current_sid
    )
    if n:
        audit.record(
            db,
            action="session.revoked_all",
            actor_id=user.id,
            resource_type="user",
            resource_id=payload.user_id,
            extra={"count": n},
        )
    db.commit()
    return {"revoked": n}

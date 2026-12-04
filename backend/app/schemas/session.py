"""Session / login-log schemas for the admin console."""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel

from app.schemas.common import ORMModel


class SessionRead(ORMModel):
    """One login session, enriched for the admin table."""

    id: uuid.UUID
    user_id: uuid.UUID
    user_email: str
    user_name: str | None = None
    ip_address: str | None = None
    user_agent: str | None = None
    device: str  # friendly "Browser on OS" label parsed from the UA
    status: str  # active | inactive | logged_out | revoked | expired
    is_current: bool = False
    created_at: datetime  # login time
    last_seen_at: datetime
    expires_at: datetime
    revoked_at: datetime | None = None
    revoked_reason: str | None = None


class RevokeUserSessionsRequest(BaseModel):
    user_id: uuid.UUID


class LoginEvent(BaseModel):
    """A row in the login log — successful or failed sign-in attempt."""

    timestamp: datetime
    action: str  # auth.login | auth.login_failed
    success: bool
    email: str | None = None
    user_id: uuid.UUID | None = None
    ip_address: str | None = None

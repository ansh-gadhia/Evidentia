"""Login sessions — the server-side record behind each issued token pair.

The platform authenticates with JWTs, but stateless tokens alone can't answer
"who is logged in, from where, and can I revoke them?". Every successful login
creates a ``UserSession`` row; its id is embedded in the access/refresh tokens as
``sid``. Each authenticated request validates and touches its session, so an
admin revoking a row (or a user logging out) invalidates the tokens on their next
call. This table is also the login log: one row per login, with source IP and
device, kept after logout/expiry for audit.
"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.base import TimestampMixin, UUIDMixin


class UserSession(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "user_sessions"

    user_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    # Where the login came from (best-effort: first X-Forwarded-For hop, else peer).
    ip_address: Mapped[str | None] = mapped_column(String(64))
    user_agent: Mapped[str | None] = mapped_column(String(512))
    # Advanced on each authenticated request (throttled) — drives active/idle status.
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    # Absolute expiry (login time + refresh-token lifetime).
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    # Set when the session ends early: user logout or an admin revoke.
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # "logout" | "admin" | "superseded" — distinguishes logged-out from revoked.
    revoked_reason: Mapped[str | None] = mapped_column(String(32))

    user: Mapped["User"] = relationship("User", lazy="joined")  # noqa: F821

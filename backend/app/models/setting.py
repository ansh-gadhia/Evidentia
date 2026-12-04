"""Server-side application settings (key/value).

A small, admin-managed store for things that must live on the server but shouldn't
be baked into the image/env — e.g. the VirusTotal API key used (hash-only) by the
malware module. Values are never returned verbatim by the API; the worker reads
them directly from the DB.
"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String, Text, func
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base

# Known setting keys.
# Stores a JSON array of {id, alias, key} — multiple VirusTotal keys can be added
# (e.g. several free keys) so the worker can rotate past per-key rate limits.
SETTING_VT_API_KEYS = "vt_api_keys"
# abuse.ch now REQUIRES an Auth-Key for MalwareBazaar — same multi-key list shape.
SETTING_MB_AUTH_KEYS = "mb_auth_keys"

# provider name (API/UI) → setting key
KEY_PROVIDERS = {
    "virustotal": SETTING_VT_API_KEYS,
    "malwarebazaar": SETTING_MB_AUTH_KEYS,
}


class Setting(Base):
    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )
    updated_by: Mapped[uuid.UUID | None] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )

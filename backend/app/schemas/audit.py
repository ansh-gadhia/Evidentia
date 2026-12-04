"""Audit-log read schema."""

from __future__ import annotations

import uuid
from datetime import datetime

from app.schemas.common import ORMModel


class AuditRead(ORMModel):
    id: uuid.UUID
    actor_id: uuid.UUID | None = None
    actor_email: str | None = None  # resolved "who" — friendlier than the UUID
    action: str
    resource_type: str | None = None
    resource_id: uuid.UUID | None = None
    resource_label: str | None = None  # resolved "what" (evidence label, case title…)
    ip_address: str | None = None
    extra: dict
    created_at: datetime

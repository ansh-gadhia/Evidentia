"""Report schemas."""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field

from app.models.report import ReportFormat, ReportStatus
from app.schemas.common import ORMModel

REPORT_SECTIONS = [
    "executive_summary",
    "evidence",
    "timeline",
    "findings",
    "indicators",
    "appendices",
]


class ReportCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    format: ReportFormat = ReportFormat.pdf
    sections: list[str] = REPORT_SECTIONS
    finding_ids: list[uuid.UUID] = []  # empty = include all case findings


class ReportRead(ORMModel):
    id: uuid.UUID
    case_id: uuid.UUID
    title: str
    format: ReportFormat
    status: ReportStatus
    storage_uri: str | None = None
    created_at: datetime

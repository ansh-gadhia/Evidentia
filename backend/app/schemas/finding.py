"""Finding and indicator schemas — the normalized analysis contract.

Every analyzer, regardless of backing tool, emits findings in this shape. This is
what makes dashboards, search, timelines, and reports tool-agnostic.
"""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field

from app.models.finding import Severity
from app.schemas.common import ORMModel


class IndicatorCreate(BaseModel):
    ioc_type: str = Field(max_length=32)
    value: str = Field(max_length=2048)
    confidence: float = Field(default=0.5, ge=0.0, le=1.0)


class IndicatorRead(ORMModel):
    id: uuid.UUID
    ioc_type: str
    value: str
    confidence: float


class FindingCreate(BaseModel):
    """Shape workers use to persist a finding (also the analyzer return contract)."""

    category: str = Field(max_length=64)
    title: str = Field(max_length=512)
    description: str | None = None
    severity: Severity = Severity.info
    data: dict = {}
    indicators: list[IndicatorCreate] = []


class FindingUpdate(BaseModel):
    reviewed: bool | None = None
    severity: Severity | None = None


class FindingRead(ORMModel):
    id: uuid.UUID
    job_id: uuid.UUID
    case_id: uuid.UUID
    category: str
    title: str
    description: str | None = None
    severity: Severity
    data: dict
    reviewed: bool
    indicators: list[IndicatorRead] = []
    created_at: datetime


class TimelineEvent(BaseModel):
    """A point on the case timeline, derived from any finding carrying a timestamp."""

    timestamp: str
    source: str  # finding category, e.g. disk.timeline / network.http
    title: str
    severity: Severity
    finding_id: uuid.UUID

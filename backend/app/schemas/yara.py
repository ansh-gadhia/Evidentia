"""YARA custom-rule schemas."""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field

from app.schemas.common import ORMModel


class CustomRuleCreate(BaseModel):
    name: str = Field(min_length=1, max_length=128)
    description: str | None = Field(default=None, max_length=512)
    source: str = Field(min_length=1)
    enabled: bool = True
    # NULL/omitted => global rule.
    case_id: uuid.UUID | None = None


class CustomRuleUpdate(BaseModel):
    name: str | None = Field(default=None, max_length=128)
    description: str | None = None
    source: str | None = None
    enabled: bool | None = None


class CustomRuleRead(ORMModel):
    id: uuid.UUID
    name: str
    description: str | None = None
    source: str
    enabled: bool
    case_id: uuid.UUID | None = None
    created_by: uuid.UUID
    created_at: datetime


class RuleValidation(BaseModel):
    valid: bool
    error: str | None = None

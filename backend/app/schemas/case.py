"""Case schemas."""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field

from app.models.case import CaseAccess, CaseStatus
from app.schemas.common import ORMModel


class CaseCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    description: str | None = None
    classification: str | None = Field(default=None, max_length=64)


class CaseUpdate(BaseModel):
    title: str | None = Field(default=None, max_length=255)
    description: str | None = None
    classification: str | None = None
    status: CaseStatus | None = None


class CaseMemberCreate(BaseModel):
    """Share a case with a user at a given access level."""

    user_id: uuid.UUID
    access_level: CaseAccess = CaseAccess.viewer


class CaseMemberUpdate(BaseModel):
    """Change an existing collaborator's access level."""

    access_level: CaseAccess


class CaseMemberRead(BaseModel):
    """A person with access to a case — the owner or a shared collaborator."""

    user_id: uuid.UUID
    email: str
    full_name: str | None = None
    # "owner" | "editor" | "viewer" — owner is synthesised, not a member row.
    access_level: str
    is_owner: bool = False


class CaseRead(ORMModel):
    id: uuid.UUID
    number: str
    title: str
    description: str | None = None
    classification: str | None = None
    status: CaseStatus
    owner_id: uuid.UUID
    # The requesting user's effective access on this case: "admin" | "owner" |
    # "editor" | "viewer". Set per-request by the endpoint; drives UI gating.
    access: str | None = None
    created_at: datetime
    updated_at: datetime


class NoteCreate(BaseModel):
    body: str = Field(min_length=1)


class NoteRead(ORMModel):
    id: uuid.UUID
    case_id: uuid.UUID
    author_id: uuid.UUID
    body: str
    created_at: datetime

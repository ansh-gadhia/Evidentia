"""User and role schemas."""

from __future__ import annotations

import uuid

from pydantic import BaseModel, Field

from app.schemas.common import ORMModel


class RoleRead(ORMModel):
    id: uuid.UUID
    name: str
    description: str | None = None
    permissions: list[str] = []
    is_system: bool = False
    # Populated by the list endpoint; omitted (None) elsewhere.
    user_count: int | None = None


class RoleCreate(BaseModel):
    name: str = Field(min_length=2, max_length=50)
    description: str | None = Field(default=None, max_length=255)
    permissions: list[str] = []


class RoleUpdate(BaseModel):
    description: str | None = Field(default=None, max_length=255)
    permissions: list[str] | None = None


class PermissionInfo(BaseModel):
    key: str
    group: str
    description: str


class UserCreate(BaseModel):
    # str, not EmailStr: internal *.local addresses must be accepted.
    email: str
    password: str = Field(min_length=8, max_length=128)
    full_name: str | None = None
    role_names: list[str] = ["analyst"]


class UserUpdate(BaseModel):
    full_name: str | None = None
    is_active: bool | None = None
    role_names: list[str] | None = None
    password: str | None = Field(default=None, min_length=8, max_length=128)


class UserRead(ORMModel):
    id: uuid.UUID
    email: str
    full_name: str | None = None
    is_active: bool
    is_superuser: bool
    roles: list[RoleRead] = []


class UserDirectoryEntry(ORMModel):
    """Minimal identity for pickers (e.g. case sharing) — no roles or status.

    Readable by any authenticated user so a case owner (not just an admin) can
    choose who to share with.
    """

    id: uuid.UUID
    email: str
    full_name: str | None = None

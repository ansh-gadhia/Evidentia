"""User, Role, and the many-to-many association."""

from __future__ import annotations

import uuid

from sqlalchemy import Boolean, Column, ForeignKey, String, Table
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.core.permissions import SYSTEM_ROLE_NAMES
from app.models.base import TimestampMixin, UUIDMixin

user_roles = Table(
    "user_roles",
    Base.metadata,
    Column("user_id", PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
    Column("role_id", PG_UUID(as_uuid=True), ForeignKey("roles.id", ondelete="CASCADE"), primary_key=True),
)


class Role(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "roles"

    name: Mapped[str] = mapped_column(String(50), unique=True, nullable=False)
    description: Mapped[str | None] = mapped_column(String(255))
    # Permission set stored as JSON so adding permissions needs no migration.
    permissions: Mapped[list[str]] = mapped_column(JSONB, default=list, nullable=False)

    users: Mapped[list[User]] = relationship(secondary=user_roles, back_populates="roles")

    @property
    def is_system(self) -> bool:
        """Seeded roles referenced by name in code — protected from edit/delete."""
        return self.name in SYSTEM_ROLE_NAMES


class User(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "users"

    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)
    full_name: Mapped[str | None] = mapped_column(String(255))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_superuser: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    roles: Mapped[list[Role]] = relationship(secondary=user_roles, back_populates="users")

    @property
    def role_names(self) -> list[str]:
        names = [r.name for r in self.roles]
        if self.is_superuser and "admin" not in names:
            names.append("admin")
        return names

    @property
    def is_admin(self) -> bool:
        """Full administrative access: the bootstrap superuser or the admin role."""
        return self.is_superuser or "admin" in self.role_names

    @property
    def permissions(self) -> set[str]:
        """Flattened permission set across all assigned roles (superuser ⇒ ``*``)."""
        perms = {p for r in self.roles for p in r.permissions}
        if self.is_superuser:
            perms.add("*")
        return perms

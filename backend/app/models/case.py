"""Case aggregate: the unit of investigation."""

from __future__ import annotations

import enum
import uuid

from sqlalchemy import Enum, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.base import TimestampMixin, UUIDMixin


class CaseStatus(str, enum.Enum):
    open = "open"
    active = "active"
    on_hold = "on_hold"
    closed = "closed"
    archived = "archived"


class CaseAccess(str, enum.Enum):
    """Per-case sharing level the owner grants a collaborator.

    Layered on top of the account-wide RBAC roles: system admins and the case
    owner always have full control; everyone else sees a case only if it is
    shared with them, at one of these levels.
    """

    viewer = "viewer"  # read-only: view every tab, change nothing
    editor = "editor"  # read + contribute: upload, run jobs, edit findings, notes


# ``CaseMember.case_role`` is a free-form string for historical reasons; collapse
# any stored/legacy value onto the two-level model above. Legacy working roles
# ("analyst"/"lead_analyst") map to editor; anything unrecognised is least-
# privilege (viewer).
_EDITOR_ALIASES: frozenset[str] = frozenset({"editor", "analyst", "lead_analyst"})


def normalize_case_role(value: str | None) -> str:
    """Return the canonical ``viewer``/``editor`` level for a stored case_role."""
    return (
        CaseAccess.editor.value
        if (value or "").lower() in _EDITOR_ALIASES
        else CaseAccess.viewer.value
    )


class Case(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "cases"

    number: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    classification: Mapped[str | None] = mapped_column(String(64))
    status: Mapped[CaseStatus] = mapped_column(
        Enum(CaseStatus, name="case_status"), default=CaseStatus.open, nullable=False
    )
    owner_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id"), nullable=False
    )

    members: Mapped[list[CaseMember]] = relationship(
        back_populates="case", cascade="all, delete-orphan"
    )
    evidence: Mapped[list] = relationship(  # type: ignore[type-arg]
        "Evidence", back_populates="case", cascade="all, delete-orphan"
    )
    findings: Mapped[list] = relationship(  # type: ignore[type-arg]
        "Finding", back_populates="case", cascade="all, delete-orphan"
    )
    notes: Mapped[list] = relationship(  # type: ignore[type-arg]
        "Note", back_populates="case", cascade="all, delete-orphan"
    )


class CaseMember(TimestampMixin, Base):
    __tablename__ = "case_members"
    __table_args__ = (UniqueConstraint("case_id", "user_id", name="uq_case_member"),)

    case_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("cases.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    # Stored as a plain string (no migration to constrain it); values are the
    # CaseAccess levels. Read back through ``normalize_case_role``.
    case_role: Mapped[str] = mapped_column(
        String(32), default=CaseAccess.viewer.value, nullable=False
    )

    case: Mapped[Case] = relationship(back_populates="members")


class Note(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "notes"

    case_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("cases.id", ondelete="CASCADE"), nullable=False
    )
    author_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    body: Mapped[str] = mapped_column(Text, nullable=False)

    case: Mapped[Case] = relationship(back_populates="notes")

"""Evidence and its tamper-evident chain-of-custody ledger."""

from __future__ import annotations

import enum
import uuid
from typing import TYPE_CHECKING

from sqlalchemy import BigInteger, Enum, ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.base import TimestampMixin, UUIDMixin

if TYPE_CHECKING:
    from app.models.case import Case


class EvidenceType(str, enum.Enum):
    disk_image = "disk_image"
    memory = "memory"
    pcap = "pcap"
    file = "file"


class EvidenceStatus(str, enum.Enum):
    uploading = "uploading"
    verifying = "verifying"
    ready = "ready"
    quarantined = "quarantined"
    error = "error"


class Evidence(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "evidence"

    case_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("cases.id", ondelete="CASCADE"), nullable=False
    )
    label: Mapped[str] = mapped_column(String(255), nullable=False)
    evidence_type: Mapped[EvidenceType] = mapped_column(
        Enum(EvidenceType, name="evidence_type"), nullable=False
    )
    # Original on-disk container format (e01, raw, dd, vmdk, vhd, mem, pcap, pcapng).
    format: Mapped[str] = mapped_column(String(16), nullable=False)
    size_bytes: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)

    md5: Mapped[str | None] = mapped_column(String(32))
    sha1: Mapped[str | None] = mapped_column(String(40))
    sha256: Mapped[str | None] = mapped_column(String(64))

    storage_uri: Mapped[str | None] = mapped_column(String(1024))
    status: Mapped[EvidenceStatus] = mapped_column(
        Enum(EvidenceStatus, name="evidence_status"),
        default=EvidenceStatus.uploading,
        nullable=False,
    )
    error: Mapped[str | None] = mapped_column(Text)
    uploaded_by: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id"), nullable=False
    )

    case: Mapped["Case"] = relationship("Case", back_populates="evidence")
    custody_events: Mapped[list[CustodyEvent]] = relationship(
        back_populates="evidence", cascade="all, delete-orphan", order_by="CustodyEvent.created_at"
    )
    jobs: Mapped[list] = relationship(  # type: ignore[type-arg]
        "AnalysisJob", back_populates="evidence", cascade="all, delete-orphan"
    )


class CustodyEvent(UUIDMixin, TimestampMixin, Base):
    """One hash-chained entry in an evidence item's chain of custody.

    ``entry_hash = sha256(prev_hash || action || actor_id || created_at || note)``
    Each entry references the previous entry's hash, making any later mutation of
    the ledger detectable.
    """

    __tablename__ = "custody_events"

    evidence_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("evidence.id", ondelete="CASCADE"), nullable=False
    )
    action: Mapped[str] = mapped_column(String(32), nullable=False)
    actor_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    note: Mapped[str | None] = mapped_column(Text)
    prev_hash: Mapped[str | None] = mapped_column(String(64))
    entry_hash: Mapped[str] = mapped_column(String(64), nullable=False)

    evidence: Mapped[Evidence] = relationship(back_populates="custody_events")

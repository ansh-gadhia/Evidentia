"""Evidence and chain-of-custody schemas."""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field, field_validator

from app.models.evidence import EvidenceStatus, EvidenceType
from app.schemas.common import ORMModel

# Allowed container formats per evidence type — enforced server-side.
ALLOWED_FORMATS: dict[EvidenceType, set[str]] = {
    EvidenceType.disk_image: {"e01", "raw", "dd", "vmdk", "vhd"},
    EvidenceType.memory: {"mem", "raw", "dmp", "lime", "vmem"},
    EvidenceType.pcap: {"pcap", "pcapng"},
    EvidenceType.file: {"bin", "raw"},
}


class EvidenceCreate(BaseModel):
    """Initialize an upload. The file is streamed in later chunks."""

    label: str = Field(min_length=1, max_length=255)
    evidence_type: EvidenceType
    format: str = Field(min_length=1, max_length=16)
    size_bytes: int = Field(ge=0)

    @field_validator("format")
    @classmethod
    def _normalize_format(cls, v: str) -> str:
        return v.lower().lstrip(".")

    def validate_format(self) -> None:
        allowed = ALLOWED_FORMATS.get(self.evidence_type, set())
        if self.format not in allowed:
            raise ValueError(
                f"format '{self.format}' not allowed for {self.evidence_type.value}; "
                f"allowed: {sorted(allowed)}"
            )


class EvidenceRead(ORMModel):
    id: uuid.UUID
    case_id: uuid.UUID
    label: str
    evidence_type: EvidenceType
    format: str
    size_bytes: int
    md5: str | None = None
    sha1: str | None = None
    sha256: str | None = None
    status: EvidenceStatus
    error: str | None = None
    created_at: datetime


class CustodyEventRead(ORMModel):
    id: uuid.UUID
    evidence_id: uuid.UUID
    action: str
    actor_id: uuid.UUID
    note: str | None = None
    prev_hash: str | None = None
    entry_hash: str
    created_at: datetime

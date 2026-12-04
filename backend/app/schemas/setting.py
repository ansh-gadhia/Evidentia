"""Schemas for admin-managed integration settings.

The API never returns a key verbatim — only its alias plus a masked hint.
"""

from __future__ import annotations

from pydantic import BaseModel, Field


class KeyInfo(BaseModel):
    id: str
    alias: str
    hint: str  # masked, e.g. "••••1a2b"


class KeyCreate(BaseModel):
    alias: str = Field(default="", max_length=64)
    key: str = Field(min_length=8, max_length=128)


class IntegrationStatus(BaseModel):
    virustotal_keys: list[KeyInfo] = []
    malwarebazaar_keys: list[KeyInfo] = []

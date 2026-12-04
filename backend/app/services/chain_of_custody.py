"""Tamper-evident chain-of-custody ledger.

Each custody entry is hash-chained to the previous one:

    entry_hash = sha256(prev_hash || action || actor_id || created_at || note)

Appending an entry only needs the latest entry's hash. Verification walks the
chain and recomputes every hash; any altered field breaks the chain from that
point forward.
"""

from __future__ import annotations

import hashlib
import uuid
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.evidence import CustodyEvent

GENESIS = "0" * 64


def _hash_entry(prev_hash: str, action: str, actor_id: uuid.UUID, ts: str, note: str) -> str:
    payload = f"{prev_hash}|{action}|{actor_id}|{ts}|{note}".encode()
    return hashlib.sha256(payload).hexdigest()


def _canonical_ts(dt: datetime) -> str:
    """Canonical UTC timestamp string used as the hashed custody timestamp.

    Both append and verify run the stored ``created_at`` through this, so a chain
    stays verifiable regardless of the database session timezone or whether the
    re-read value came back tz-aware. Naive values are assumed to be UTC.
    """
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC).isoformat()


def append_event(
    db: Session,
    *,
    evidence_id: uuid.UUID,
    action: str,
    actor_id: uuid.UUID,
    note: str = "",
) -> CustodyEvent:
    last = db.execute(
        select(CustodyEvent)
        .where(CustodyEvent.evidence_id == evidence_id)
        .order_by(CustodyEvent.created_at.desc())
        .limit(1)
    ).scalar_one_or_none()

    prev_hash = last.entry_hash if last else GENESIS
    # The hashed timestamp MUST be the value we persist as created_at, otherwise
    # verify_chain (which re-reads created_at) can never reproduce this hash.
    # Relying on the DB server_default would store a different instant → every
    # chain would falsely read as tampered.
    created = datetime.now(UTC)
    entry_hash = _hash_entry(prev_hash, action, actor_id, _canonical_ts(created), note)

    event = CustodyEvent(
        evidence_id=evidence_id,
        action=action,
        actor_id=actor_id,
        note=note,
        prev_hash=prev_hash,
        entry_hash=entry_hash,
        created_at=created,
    )
    db.add(event)
    db.flush()
    return event


def verify_chain(db: Session, evidence_id: uuid.UUID) -> bool:
    """Return True if the custody chain for this evidence is intact."""
    events = (
        db.execute(
            select(CustodyEvent)
            .where(CustodyEvent.evidence_id == evidence_id)
            .order_by(CustodyEvent.created_at.asc())
        )
        .scalars()
        .all()
    )
    prev = GENESIS
    for ev in events:
        expected = _hash_entry(
            prev, ev.action, ev.actor_id, _canonical_ts(ev.created_at), ev.note or ""
        )
        if ev.prev_hash != prev or ev.entry_hash != expected:
            return False
        prev = ev.entry_hash
    return True

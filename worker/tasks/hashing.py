"""Evidence hashing & verification task.

Runs after upload completes: streams the file once to compute MD5/SHA1/SHA256,
records them, flips the evidence to ``ready``, and writes the first (genesis)
chain-of-custody entry (``acquired``). This is intentionally a worker task — a
multi-hundred-GB hash must never block an API worker.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from pathlib import Path

import imaging
from app.core.database import SessionLocal
from app.core.logging import get_logger
from app.models.evidence import Evidence, EvidenceStatus
from app.services import chain_of_custody as custody
from app.services.hashing import compute_hashes_multi
from celery_app import celery

logger = get_logger(__name__)


@celery.task(name="tasks.hashing.run", bind=False)
def run(evidence_id: str) -> dict:
    eid = uuid.UUID(evidence_id)
    db = SessionLocal()
    try:
        ev = db.get(Evidence, eid)
        if ev is None:
            return {"evidence_id": evidence_id, "status": "missing"}
        nominal = Path(ev.storage_uri) if ev.storage_uri else None
        if nominal is None:
            ev.status = EvidenceStatus.error
            ev.error = "no storage path recorded for hashing"
            db.commit()
            return {"evidence_id": evidence_id, "status": "error"}

        # Resolve an ordered fragment set (EWF/raw split) to its physical parts;
        # a single-file upload resolves to just itself.
        mode, files = imaging.resolve_image_files(nominal.parent, nominal)
        files = [f for f in files if f.exists()]
        if not files:
            ev.status = EvidenceStatus.error
            ev.error = "uploaded file(s) not found for hashing"
            db.commit()
            return {"evidence_id": evidence_id, "status": "error"}

        digests = compute_hashes_multi(files)
        ev.md5, ev.sha1, ev.sha256 = digests["md5"], digests["sha1"], digests["sha256"]
        ev.size_bytes = sum(f.stat().st_size for f in files)
        ev.status = EvidenceStatus.ready

        seg_note = f"; {len(files)} segments ({mode})" if len(files) > 1 else ""
        custody.append_event(
            db,
            evidence_id=ev.id,
            action="acquired",
            actor_id=ev.uploaded_by,
            note=f"sha256={ev.sha256}{seg_note}; verified {datetime.now(UTC).isoformat()}",
        )
        db.commit()
        logger.info("evidence.hashed", evidence_id=evidence_id, sha256=ev.sha256)
        return {"evidence_id": evidence_id, "status": "ready", **digests}
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        ev = db.get(Evidence, eid)
        if ev is not None:
            ev.status = EvidenceStatus.error
            ev.error = str(exc)[:4000]
            db.commit()
        logger.error("evidence.hash_failed", evidence_id=evidence_id, error=str(exc))
        return {"evidence_id": evidence_id, "status": "error", "error": str(exc)}
    finally:
        db.close()

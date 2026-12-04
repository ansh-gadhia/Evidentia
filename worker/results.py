"""Shared helpers for job state transitions and persisting normalized findings.

Every analyzer task funnels through these so status tracking and finding
persistence are consistent across modules.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from app.core.database import SessionLocal
from app.models.finding import Finding, Indicator
from app.models.job import AnalysisJob, JobStatus
from sqlalchemy import delete, select
from sqlalchemy.orm import Session


def mark_running(db: Session, job: AnalysisJob) -> None:
    job.status = JobStatus.running
    job.started_at = datetime.now(UTC)
    job.progress = 0
    db.commit()


def set_progress(job_id: uuid.UUID, progress: int) -> None:
    """Lightweight progress update in its own short-lived session."""
    with SessionLocal() as db:
        job = db.get(AnalysisJob, job_id)
        if job:
            job.progress = max(0, min(100, progress))
            db.commit()


def mark_succeeded(db: Session, job: AnalysisJob) -> None:
    job.status = JobStatus.succeeded
    job.progress = 100
    job.finished_at = datetime.now(UTC)
    db.commit()


def mark_failed(db: Session, job: AnalysisJob, error: str) -> None:
    job.status = JobStatus.failed
    job.error = error[:4000]
    job.finished_at = datetime.now(UTC)
    db.commit()


def clear_prior_findings(db: Session, job: AnalysisJob) -> int:
    """Delete findings from earlier runs of the SAME module on the SAME evidence so a
    re-run replaces results instead of duplicating them (cascades to indicators)."""
    sibling_jobs = select(AnalysisJob.id).where(
        AnalysisJob.evidence_id == job.evidence_id,
        AnalysisJob.module == job.module,
    )
    result = db.execute(delete(Finding).where(Finding.job_id.in_(sibling_jobs)))
    db.commit()
    return result.rowcount or 0


def _scrub(value):
    """Recursively strip NUL bytes (U+0000) from any string in the structure.

    PostgreSQL ``text``/``JSONB`` cannot store U+0000, yet forensic tools routinely
    emit it from binary or UTF-16 file content (e.g. a recovered ``Zone.Identifier``
    stream). Left in, a single NUL aborts the whole findings INSERT
    (``psycopg.errors.UntranslatableCharacter``). Strip it everywhere before persist.
    """
    if isinstance(value, str):
        return value.replace("\x00", "") if "\x00" in value else value
    if isinstance(value, dict):
        return {_scrub(k): _scrub(v) for k, v in value.items()}
    if isinstance(value, list | tuple):
        return [_scrub(v) for v in value]
    return value


def _trunc(value, limit: int):
    """Clamp a string to a VARCHAR column length (chars), appending an ellipsis.

    Central safety net so any analyzer (e.g. a network finding titled with a huge
    URL) can never overflow a bounded column and abort the whole persist. Also strips
    NUL bytes that PostgreSQL refuses to store.
    """
    if value is None:
        return None
    s = str(value).replace("\x00", "")
    return s if len(s) <= limit else s[: limit - 1] + "…"


def persist_findings(db: Session, job: AnalysisJob, findings: list[dict]) -> int:
    """Persist analyzer output (list of FindingCreate-shaped dicts).

    Bounded string columns are truncated to fit (title 512, category 64,
    indicator ioc_type 32 / value 2048); ``description`` and ``data`` are
    unbounded (Text / JSONB) so they keep the full content. All strings are scrubbed
    of NUL bytes (U+0000), which PostgreSQL text/JSONB cannot store.
    """
    count = 0
    for f in findings:
        finding = Finding(
            job_id=job.id,
            case_id=job.case_id,
            category=_trunc(f["category"], 64),
            title=_trunc(f["title"], 512),
            description=_scrub(f.get("description")),
            severity=f.get("severity", "info"),
            data=_scrub(f.get("data", {})),
        )
        db.add(finding)
        db.flush()
        for ind in f.get("indicators", []):
            db.add(
                Indicator(
                    finding_id=finding.id,
                    ioc_type=_trunc(ind["ioc_type"], 32),
                    value=_trunc(ind["value"], 2048),
                    confidence=ind.get("confidence", 0.5),
                )
            )
        count += 1
    db.commit()
    return count

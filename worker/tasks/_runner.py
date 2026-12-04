"""Generic analysis-task runner shared by every module task.

Encapsulates the job state machine (running → succeeded/failed), result
persistence, and the post-analysis custody event, so each module task is a
two-line binding of a Celery name to an analyzer class.
"""

from __future__ import annotations

import uuid
from collections.abc import Callable
from pathlib import Path

from app.core.database import SessionLocal
from app.core.logging import get_logger
from app.models.job import AnalysisJob
from app.services import chain_of_custody as custody
from sqlalchemy.orm import Session
import results
from analyzers.base import AnalyzerError, BaseAnalyzer

logger = get_logger(__name__)

# Optional callback to enrich job params at run time (e.g. inject YARA rule sources
# fetched from the DB). Receives (db, job) and returns extra params to merge.
ParamAugmentor = Callable[[Session, AnalysisJob], dict]


def run_analysis(
    job_id_str: str,
    analyzer_cls: type[BaseAnalyzer],
    *,
    augment_params: ParamAugmentor | None = None,
) -> dict:
    job_id = uuid.UUID(job_id_str)
    db = SessionLocal()
    try:
        job = db.get(AnalysisJob, job_id)
        if job is None:
            raise AnalyzerError(f"job {job_id} not found")
        evidence = job.evidence
        if not evidence.storage_uri:
            raise AnalyzerError("evidence has no storage_uri")
        results.mark_running(db, job)

        params = dict(job.params or {})
        if augment_params is not None:
            params.update(augment_params(db, job))

        analyzer = analyzer_cls(
            job_id=job.id, evidence_path=Path(evidence.storage_uri), params=params
        )
        # Let the analyzer report live progress (its own short-lived DB session).
        analyzer.progress_cb = lambda pct, _jid=job.id: results.set_progress(_jid, pct)
        findings = analyzer.analyze()
        results.set_progress(job.id, 95)  # analysis done, persisting findings
        # Replace any prior results for this evidence+module so re-runs don't duplicate.
        results.clear_prior_findings(db, job)
        count = results.persist_findings(db, job, findings)

        custody.append_event(
            db,
            evidence_id=evidence.id,
            action="analyzed",
            actor_id=job.created_by,
            note=f"{job.module.value} analysis: {count} findings",
        )
        results.mark_succeeded(db, job)
        logger.info("task.success", job_id=job_id_str, findings=count)
        return {"job_id": job_id_str, "findings": count, "status": "succeeded"}
    except Exception as exc:  # noqa: BLE001 - record any failure on the job
        db.rollback()
        job = db.get(AnalysisJob, job_id)
        if job is not None:
            results.mark_failed(db, job, str(exc))
        logger.error("task.failed", job_id=job_id_str, error=str(exc))
        return {"job_id": job_id_str, "status": "failed", "error": str(exc)}
    finally:
        db.close()

"""YARA scan task.

Fetches the custom rules requested for the job (explicit ids plus any enabled
case-scoped/global rules) from the database, injects their validated sources into
the analyzer params, then runs the standard analysis pipeline.
"""

from __future__ import annotations

import uuid

from app.models.job import AnalysisJob
from app.models.yara import CustomRule
from celery_app import celery
from sqlalchemy import or_, select
from sqlalchemy.orm import Session
from tasks._runner import run_analysis
from analyzers.yara_analyzer import YaraAnalyzer


def _load_custom_sources(db: Session, job: AnalysisJob) -> dict:
    """Build the {custom_sources: {namespace: source}} augmentation for this job."""
    requested_ids = [uuid.UUID(s) for s in job.params.get("custom_rule_ids", [])]
    # Enabled rules in scope (global + this case), plus any explicitly requested by id.
    in_scope = CustomRule.enabled.is_(True) & or_(
        CustomRule.case_id.is_(None), CustomRule.case_id == job.case_id
    )
    conditions = [in_scope]
    if requested_ids:
        conditions.append(CustomRule.id.in_(requested_ids))
    stmt = select(CustomRule).where(or_(*conditions))
    sources: dict[str, str] = {}
    for rule in db.execute(stmt).scalars():
        sources[f"custom__{rule.name}__{str(rule.id)[:8]}"] = rule.source
    return {"custom_sources": sources}


@celery.task(name="tasks.yara.run", bind=False)
def run(job_id: str) -> dict:
    return run_analysis(job_id, YaraAnalyzer, augment_params=_load_custom_sources)

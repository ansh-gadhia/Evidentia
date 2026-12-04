"""Findings and aggregated indicators."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.api.v1.endpoints.cases import get_case_for_user
from app.core.database import get_db
from app.core.exceptions import NotFoundError
from app.models.case import Case, CaseMember
from app.models.finding import Finding, Indicator, Severity
from app.models.job import AnalysisJob, JobModule, JobStatus
from app.models.user import User
from app.schemas.finding import FindingRead, FindingUpdate, IndicatorRead, TimelineEvent

router = APIRouter()


def _accessible_case_ids(db: Session, user: User) -> list[uuid.UUID]:
    if user.is_superuser or "admin" in user.role_names:
        return list(db.execute(select(Case.id)).scalars())
    stmt = (
        select(Case.id)
        .outerjoin(CaseMember, CaseMember.case_id == Case.id)
        .where((Case.owner_id == user.id) | (CaseMember.user_id == user.id))
        .distinct()
    )
    return list(db.execute(stmt).scalars())


@router.get("/cases/{case_id}/findings", response_model=list[FindingRead])
def list_findings(
    case_id: uuid.UUID,
    severity: Severity | None = Query(default=None),
    category: str | None = Query(default=None),
    module: JobModule | None = Query(default=None, description="Filter by module (category prefix)"),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[Finding]:
    get_case_for_user(db, case_id, user)
    stmt = select(Finding).where(Finding.case_id == case_id)
    if severity:
        stmt = stmt.where(Finding.severity == severity)
    if category:
        stmt = stmt.where(Finding.category == category)
    if module:
        stmt = stmt.where(Finding.category.like(f"{module.value}.%"))
    return list(db.execute(stmt.order_by(Finding.created_at.desc())).scalars())


@router.patch("/findings/{finding_id}", response_model=FindingRead)
def update_finding(
    finding_id: uuid.UUID,
    payload: FindingUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Finding:
    finding = db.get(Finding, finding_id)
    if not finding:
        raise NotFoundError("Finding not found")
    get_case_for_user(db, finding.case_id, user, write=True)
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(finding, field, value)
    db.commit()
    db.refresh(finding)
    return finding


@router.get("/cases/{case_id}/indicators", response_model=list[IndicatorRead])
def list_indicators(
    case_id: uuid.UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> list[Indicator]:
    get_case_for_user(db, case_id, user)
    stmt = (
        select(Indicator)
        .join(Finding, Finding.id == Indicator.finding_id)
        .where(Finding.case_id == case_id)
    )
    return list(db.execute(stmt).scalars())


@router.get("/cases/{case_id}/timeline", response_model=list[TimelineEvent])
def case_timeline(
    case_id: uuid.UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> list[TimelineEvent]:
    """Chronological events derived from any finding that carries a `timestamp`."""
    get_case_for_user(db, case_id, user)
    findings = db.execute(select(Finding).where(Finding.case_id == case_id)).scalars()
    events: list[TimelineEvent] = []
    for f in findings:
        ts = f.data.get("timestamp") if isinstance(f.data, dict) else None
        if ts:
            events.append(
                TimelineEvent(
                    timestamp=str(ts),
                    source=f.category,
                    title=f.title,
                    severity=f.severity,
                    finding_id=f.id,
                )
            )
    events.sort(key=lambda e: e.timestamp)
    return events


@router.get("/me/findings", response_model=list[FindingRead])
def my_findings(
    module: JobModule | None = Query(default=None),
    category: str | None = Query(default=None, description="Exact finding category, e.g. network.dns"),
    severity: Severity | None = Query(default=None),
    limit: int = Query(default=100, le=500),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[Finding]:
    """Findings across all cases the user can access — powers the module dashboards.

    Returns at most ``limit`` (most recent first). For exact totals over the full
    corpus — regardless of this cap — use ``/me/module-summary``.
    """
    case_ids = _accessible_case_ids(db, user)
    if not case_ids:
        return []
    stmt = select(Finding).where(Finding.case_id.in_(case_ids))
    if module:
        stmt = stmt.where(Finding.category.like(f"{module.value}.%"))
    if category:
        stmt = stmt.where(Finding.category == category)
    if severity:
        stmt = stmt.where(Finding.severity == severity)
    return list(db.execute(stmt.order_by(Finding.created_at.desc()).limit(limit)).scalars())


@router.get("/me/module-summary")
def my_module_summary(
    module: JobModule = Query(description="Module to summarize (network, memory, disk, yara)"),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Exact cross-case aggregates for a module dashboard, over ALL findings.

    Unlike ``/me/findings`` (which caps the row payload), this computes counts in
    SQL so the dashboard's headline KPIs and priority counts stay accurate no
    matter how many findings a case produced. Shape:

    ``{module, cases, total, by_category, severity_by_category, indicators}``
    where ``severity_by_category[cat][sev] = n``.
    """
    case_ids = _accessible_case_ids(db, user)
    empty = {
        "module": module.value,
        "cases": 0,
        "total": 0,
        "by_category": {},
        "severity_by_category": {},
        "indicators": 0,
    }
    if not case_ids:
        return empty

    scope = (
        Finding.case_id.in_(case_ids),
        Finding.category.like(f"{module.value}.%"),
    )

    grouped = db.execute(
        select(Finding.category, Finding.severity, func.count())
        .where(*scope)
        .group_by(Finding.category, Finding.severity)
    ).all()

    by_category: dict[str, int] = {}
    severity_by_category: dict[str, dict[str, int]] = {}
    total = 0
    for cat, sev, n in grouped:
        sev_key = getattr(sev, "value", str(sev))
        by_category[cat] = by_category.get(cat, 0) + n
        severity_by_category.setdefault(cat, {})[sev_key] = n
        total += n

    cases = db.scalar(
        select(func.count(func.distinct(Finding.case_id))).where(*scope)
    )
    indicators = db.scalar(
        select(func.count())
        .select_from(Indicator)
        .join(Finding, Finding.id == Indicator.finding_id)
        .where(*scope)
    )

    return {
        "module": module.value,
        "cases": cases or 0,
        "total": total,
        "by_category": by_category,
        "severity_by_category": severity_by_category,
        "indicators": indicators or 0,
    }


@router.get("/me/stats")
def my_stats(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Cross-case counters for the dashboard (jobs in flight, severe findings)."""
    case_ids = _accessible_case_ids(db, user)
    if not case_ids:
        return {"running_jobs": 0, "critical_findings": 0, "high_findings": 0}

    running = db.scalar(
        select(func.count())
        .select_from(AnalysisJob)
        .where(
            AnalysisJob.case_id.in_(case_ids),
            AnalysisJob.status.in_([JobStatus.queued, JobStatus.running]),
        )
    )
    by_sev = dict(
        db.execute(
            select(Finding.severity, func.count())
            .where(Finding.case_id.in_(case_ids))
            .group_by(Finding.severity)
        ).all()
    )
    return {
        "running_jobs": running or 0,
        "critical_findings": by_sev.get(Severity.critical, 0),
        "high_findings": by_sev.get(Severity.high, 0),
    }

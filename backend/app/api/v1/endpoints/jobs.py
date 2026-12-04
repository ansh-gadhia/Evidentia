"""Analysis job endpoints: enqueue, status, cancel."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.api.v1.endpoints.cases import get_case_for_user
from app.core.database import get_db
from app.core.exceptions import ConflictError, EvidentiaError, NotFoundError
from app.models.evidence import Evidence, EvidenceStatus
from app.models.job import AnalysisJob, JobModule, JobStatus
from app.models.user import User
from app.schemas.job import JobCreate, JobRead
from app.services import audit
from app.services import jobs as job_service

router = APIRouter()


@router.post("", response_model=JobRead, status_code=202)
def create_job(
    payload: JobCreate,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> AnalysisJob:
    evidence = db.get(Evidence, payload.evidence_id)
    if not evidence:
        raise NotFoundError("Evidence not found")
    get_case_for_user(db, evidence.case_id, user, write=True)
    if evidence.status != EvidenceStatus.ready:
        raise ConflictError(f"Evidence not ready for analysis (status={evidence.status.value})")

    try:
        job = job_service.create_and_dispatch(
            db,
            case_id=evidence.case_id,
            evidence_id=evidence.id,
            module=payload.module,
            raw_params=payload.params,
            created_by=user.id,
        )
    except ValueError as exc:  # param validation failed
        raise EvidentiaError(f"Invalid job parameters: {exc}") from exc

    audit.record(
        db,
        action="job.create",
        actor_id=user.id,
        resource_type="job",
        resource_id=job.id,
        ip_address=request.client.host if request.client else None,
        extra={"module": payload.module.value},
    )
    db.commit()
    db.refresh(job)
    return job


@router.get("", response_model=list[JobRead])
def list_jobs(
    case_id: uuid.UUID | None = Query(default=None),
    evidence_id: uuid.UUID | None = Query(default=None),
    module: JobModule | None = Query(default=None),
    status: JobStatus | None = Query(default=None),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[AnalysisJob]:
    """List jobs. Requires a case_id or evidence_id scope the user can access."""
    if case_id is None and evidence_id is None:
        raise EvidentiaError("Provide case_id or evidence_id to list jobs")
    stmt = select(AnalysisJob)
    if evidence_id is not None:
        ev = db.get(Evidence, evidence_id)
        if not ev:
            raise NotFoundError("Evidence not found")
        get_case_for_user(db, ev.case_id, user)
        stmt = stmt.where(AnalysisJob.evidence_id == evidence_id)
    if case_id is not None:
        get_case_for_user(db, case_id, user)
        stmt = stmt.where(AnalysisJob.case_id == case_id)
    if module is not None:
        stmt = stmt.where(AnalysisJob.module == module)
    if status is not None:
        stmt = stmt.where(AnalysisJob.status == status)
    return list(db.execute(stmt.order_by(AnalysisJob.created_at.desc())).scalars())


@router.get("/{job_id}", response_model=JobRead)
def get_job(
    job_id: uuid.UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> AnalysisJob:
    job = db.get(AnalysisJob, job_id)
    if not job:
        raise NotFoundError("Job not found")
    get_case_for_user(db, job.case_id, user)
    return job


@router.post("/{job_id}/cancel", response_model=JobRead)
def cancel_job(
    job_id: uuid.UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> AnalysisJob:
    job = db.get(AnalysisJob, job_id)
    if not job:
        raise NotFoundError("Job not found")
    get_case_for_user(db, job.case_id, user, write=True)
    if job.status in (JobStatus.succeeded, JobStatus.failed, JobStatus.cancelled):
        raise ConflictError(f"Job already {job.status.value}")
    job_service.request_cancel(job)
    job.status = JobStatus.cancelled
    audit.record(db, action="job.cancel", actor_id=user.id, resource_type="job", resource_id=job.id)
    db.commit()
    db.refresh(job)
    return job

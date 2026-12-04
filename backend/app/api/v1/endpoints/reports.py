"""Report generation endpoints.

Generation is dispatched to the worker (PDF/HTML rendering is CPU-bound). The
endpoint records intent and returns a pending report the client polls.
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.api.v1.endpoints.cases import get_case_for_user
from app.core.database import get_db
from app.core.exceptions import ConflictError, NotFoundError
from app.models.report import Report, ReportStatus
from app.models.user import User
from app.schemas.report import ReportCreate, ReportRead
from app.services import audit
from app.services import jobs as job_service

router = APIRouter()


@router.post("/cases/{case_id}/reports", response_model=ReportRead, status_code=202)
def create_report(
    case_id: uuid.UUID,
    payload: ReportCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Report:
    get_case_for_user(db, case_id, user)
    report = Report(
        case_id=case_id,
        title=payload.title,
        format=payload.format,
        status=ReportStatus.pending,
        sections={"sections": payload.sections, "finding_ids": [str(i) for i in payload.finding_ids]},
        generated_by=user.id,
    )
    db.add(report)
    db.flush()
    audit.record(
        db, action="report.create", actor_id=user.id, resource_type="report", resource_id=report.id
    )
    db.commit()
    db.refresh(report)
    # Render asynchronously in the worker (PDF/HTML is CPU-bound).
    job_service.enqueue_report(report.id)
    return report


@router.get("/cases/{case_id}/reports", response_model=list[ReportRead])
def list_reports(
    case_id: uuid.UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> list[Report]:
    """All reports for a case, newest first (the panel polls this while rendering)."""
    get_case_for_user(db, case_id, user)
    return list(
        db.execute(
            select(Report).where(Report.case_id == case_id).order_by(Report.created_at.desc())
        ).scalars()
    )


@router.get("/reports/{report_id}", response_model=ReportRead)
def get_report(
    report_id: uuid.UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> Report:
    report = db.get(Report, report_id)
    if not report:
        raise NotFoundError("Report not found")
    get_case_for_user(db, report.case_id, user)
    return report


@router.get("/reports/{report_id}/download")
def download_report(
    report_id: uuid.UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> FileResponse:
    report = db.get(Report, report_id)
    if not report:
        raise NotFoundError("Report not found")
    get_case_for_user(db, report.case_id, user)
    if report.status != ReportStatus.ready or not report.storage_uri:
        raise ConflictError("Report is not ready")
    return FileResponse(report.storage_uri, filename=f"{report.title}.{report.format.value}")

"""Report rendering task.

Gathers the report context (shared backend service), renders to the requested
format (HTML/PDF/JSON), writes it to the reports store, and flips the report to
``ready`` (or ``failed``).
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from pathlib import Path

from app.core.database import SessionLocal
from app.core.logging import get_logger
from app.models.report import Report, ReportFormat, ReportStatus
from app.services.reporting import collect_report_context
from app.services.storage import ensure_parent, report_path
from celery_app import celery
from reporting import render_html, render_json, render_pdf

logger = get_logger(__name__)


@celery.task(name="tasks.report.render", bind=False)
def render(report_id: str) -> dict:
    rid = uuid.UUID(report_id)
    db = SessionLocal()
    try:
        report = db.get(Report, rid)
        if report is None:
            return {"report_id": report_id, "status": "missing"}
        report.status = ReportStatus.rendering
        db.commit()

        generated_at = datetime.now(UTC).strftime("%Y-%m-%d %H:%M:%S UTC")
        context = collect_report_context(db, report, generated_at=generated_at)

        out: Path = report_path(report.case_id, report.id, report.format.value)
        ensure_parent(out)
        if report.format == ReportFormat.json:
            out.write_text(render_json(context), encoding="utf-8")
        else:
            html = render_html(context)
            if report.format == ReportFormat.pdf:
                out.write_bytes(render_pdf(html))
            else:  # html
                out.write_text(html, encoding="utf-8")

        report.storage_uri = str(out)
        report.status = ReportStatus.ready
        db.commit()
        logger.info("report.rendered", report_id=report_id, format=report.format.value)
        return {"report_id": report_id, "status": "ready", "path": str(out)}
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        report = db.get(Report, rid)
        if report is not None:
            report.status = ReportStatus.failed
            db.commit()
        logger.error("report.failed", report_id=report_id, error=str(exc))
        return {"report_id": report_id, "status": "failed", "error": str(exc)}
    finally:
        db.close()

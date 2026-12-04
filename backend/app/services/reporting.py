"""Assemble the data context for a case report.

This is the single place that gathers everything a report needs — case metadata,
evidence with integrity hashes and a verified chain of custody, curated findings,
aggregated indicators, and a derived timeline. The worker renders this context to
HTML/PDF/JSON, so the *what* (here) is separated from the *how* (templates).
"""

from __future__ import annotations

import uuid
from collections import Counter

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.case import Case
from app.models.evidence import Evidence
from app.models.finding import Finding, Indicator
from app.models.malware_scan import MalwareScan
from app.models.report import Report
from app.models.user import User
from app.services import chain_of_custody as coc

_SEVERITY_ORDER = {"critical": 0, "high": 1, "medium": 2, "low": 3, "info": 4}


def _defang(value: str) -> str:
    """Render an indicator non-clickable for the printed report (mirrors the engine)."""
    out = value
    if out[:4].lower() == "http":
        out = "hxxp" + out[4:]
    if out[:6].lower() == "ftp://":
        out = "fxp://" + out[6:]
    return out.replace("://", "[://]").replace(".", "[.]").replace("@", "[at]")


def _collect_malware_scans(db: Session, case_id: uuid.UUID) -> list[dict]:
    """Case-linked malware scans (files sent to analysis from the case's disk image)."""
    rows = (
        db.execute(
            select(MalwareScan)
            .where(MalwareScan.case_id == case_id)
            .order_by(MalwareScan.created_at.desc())
        )
        .scalars()
        .all()
    )
    scans: list[dict] = []
    for s in rows:
        report = s.report if isinstance(s.report, dict) else {}
        iocs = report.get("iocs", {}) if isinstance(report, dict) else {}
        flat_iocs: list[str] = []
        for bucket in ("urls", "domains", "ipv4", "ipv6", "emails"):
            flat_iocs.extend(iocs.get(bucket, []) or [])
        contributions = (report.get("risk", {}) or {}).get("contributions", []) or []
        scans.append(
            {
                "filename": s.filename,
                "source": s.source,
                "source_ref": s.source_ref,
                "sha256": s.sha256,
                "detected_format": s.detected_format,
                "status": s.status.value,
                "risk_score": s.risk_score,
                "risk_band": s.risk_band,
                "yara_count": s.yara_count,
                "ioc_count": s.ioc_count,
                "yara_rules": [m.get("rule") for m in (report.get("yara") or [])][:10],
                "top_signals": [c.get("reason") for c in contributions[:6] if c.get("reason")],
                "iocs": [_defang(v) for v in flat_iocs[:15]],
                "error": s.error,
            }
        )
    return scans


def collect_report_context(db: Session, report: Report, *, generated_at: str) -> dict:
    case = db.get(Case, report.case_id)
    if case is None:
        raise ValueError("case not found for report")

    owner = db.get(User, case.owner_id)
    generator = db.get(User, report.generated_by)

    # ── Evidence + custody ───────────────────────────────────────────────--
    evidence_rows = (
        db.execute(select(Evidence).where(Evidence.case_id == case.id)).scalars().all()
    )
    evidence = [
        {
            "label": e.label,
            "type": e.evidence_type.value,
            "format": e.format,
            "size_bytes": e.size_bytes,
            "md5": e.md5,
            "sha1": e.sha1,
            "sha256": e.sha256,
            "status": e.status.value,
            "custody_intact": coc.verify_chain(db, e.id),
            "acquired_at": e.created_at.isoformat() if e.created_at else None,
        }
        for e in evidence_rows
    ]

    # ── Findings (curated or all) ────────────────────────────────────────--
    sections_cfg = report.sections or {}
    finding_id_strs = sections_cfg.get("finding_ids") or []
    stmt = select(Finding).where(Finding.case_id == case.id)
    if finding_id_strs:
        ids = [uuid.UUID(s) for s in finding_id_strs]
        stmt = stmt.where(Finding.id.in_(ids))
    findings_rows = db.execute(stmt).scalars().all()
    findings_rows.sort(key=lambda f: _SEVERITY_ORDER.get(f.severity.value, 9))

    findings = [
        {
            "id": str(f.id),
            "category": f.category,
            "title": f.title,
            "description": f.description,
            "severity": f.severity.value,
            "reviewed": f.reviewed,
            "data": f.data,
        }
        for f in findings_rows
    ]
    severity_counts = Counter(f["severity"] for f in findings)

    # ── Indicators (deduped) ─────────────────────────────────────────────--
    finding_ids = [f.id for f in findings_rows]
    indicators = []
    seen: set[tuple[str, str]] = set()
    if finding_ids:
        ind_rows = (
            db.execute(select(Indicator).where(Indicator.finding_id.in_(finding_ids)))
            .scalars()
            .all()
        )
        for i in ind_rows:
            key = (i.ioc_type, i.value)
            if key in seen:
                continue
            seen.add(key)
            indicators.append({"type": i.ioc_type, "value": i.value, "confidence": i.confidence})

    # ── Timeline (findings carrying a timestamp) ─────────────────────────--
    timeline = sorted(
        (
            {
                "timestamp": str(f.data["timestamp"]),
                "source": f.category,
                "title": f.title,
                "severity": f.severity.value,
            }
            for f in findings_rows
            if isinstance(f.data, dict) and f.data.get("timestamp")
        ),
        key=lambda e: e["timestamp"],
    )

    # ── Malware scans linked to this case (files sent from the disk browser) ──
    malware_scans = _collect_malware_scans(db, case.id)

    return {
        "report": {
            "id": str(report.id),
            "title": report.title,
            "format": report.format.value,
            "generated_at": generated_at,
            "generated_by": generator.email if generator else None,
            "sections": sections_cfg.get("sections", []),
        },
        "case": {
            "number": case.number,
            "title": case.title,
            "description": case.description,
            "classification": case.classification,
            "status": case.status.value,
            "owner": owner.email if owner else None,
            "created_at": case.created_at.isoformat() if case.created_at else None,
        },
        "evidence": evidence,
        "findings": findings,
        "severity_counts": dict(severity_counts),
        "indicators": indicators,
        "timeline": timeline,
        "malware_scans": malware_scans,
        "stats": {
            "evidence_count": len(evidence),
            "finding_count": len(findings),
            "indicator_count": len(indicators),
            "malware_scan_count": len(malware_scans),
        },
    }

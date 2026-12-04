"""Evidence/artifact storage placement with path-traversal protection.

Storage is split into:
  * evidence  — immutable originals (read-only to the API)
  * artifacts — derived worker outputs
  * reports   — generated reports

All resolved paths are confined to their root; any attempt to escape via ``..``
or absolute injection raises ``ValueError``.
"""

from __future__ import annotations

import uuid
from pathlib import Path

from app.core.config import settings


def _safe_join(root: str, *parts: str) -> Path:
    base = Path(root).resolve()
    target = base.joinpath(*parts).resolve()
    if base != target and base not in target.parents:
        raise ValueError(f"path escapes storage root: {target}")
    return target


def evidence_path(case_id: uuid.UUID, evidence_id: uuid.UUID, filename: str) -> Path:
    """Deterministic immutable location for an evidence original."""
    safe_name = Path(filename).name  # strip any directory components
    return _safe_join(settings.EVIDENCE_DIR, str(case_id), str(evidence_id), safe_name)


def artifacts_dir(job_id: uuid.UUID) -> Path:
    """Per-job working directory for derived artifacts."""
    return _safe_join(settings.ARTIFACTS_DIR, str(job_id))


def report_path(case_id: uuid.UUID, report_id: uuid.UUID, fmt: str) -> Path:
    return _safe_join(settings.REPORTS_DIR, str(case_id), f"{report_id}.{fmt}")


def malware_sample_path(scan_id: uuid.UUID, filename: str) -> Path:
    """Deterministic, confined location for a standalone malware sample.

    The file is written once and treated read-only thereafter; the worker only
    ever opens it for static inspection (it never executes it).
    """
    safe_name = Path(filename).name or "sample.bin"
    return _safe_join(settings.MALWARE_DIR, str(scan_id), safe_name)


def remove_malware_files(scan_id: uuid.UUID) -> None:
    """Delete a standalone scan's stored sample (best-effort, confined to the root)."""
    import shutil

    target = _safe_join(settings.MALWARE_DIR, str(scan_id))
    shutil.rmtree(target, ignore_errors=True)


def ensure_parent(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)


def remove_evidence_files(case_id: uuid.UUID, evidence_id: uuid.UUID) -> None:
    """Delete an evidence item's stored files (best-effort, confined to the root)."""
    import shutil

    target = _safe_join(settings.EVIDENCE_DIR, str(case_id), str(evidence_id))
    shutil.rmtree(target, ignore_errors=True)
    # Drop the cached raw export (E01→raw) keyed by the evidence UUID, if any.
    try:
        cached = _safe_join(settings.ARTIFACTS_DIR, "_raw", f"{evidence_id}.raw")
        cached.unlink(missing_ok=True)
    except (ValueError, OSError):
        pass


def remove_case_data(case_id: uuid.UUID) -> None:
    """Delete all on-disk data for a case (evidence, artifacts, reports)."""
    import shutil

    for root in (settings.EVIDENCE_DIR, settings.ARTIFACTS_DIR, settings.REPORTS_DIR):
        try:
            shutil.rmtree(_safe_join(root, str(case_id)), ignore_errors=True)
        except ValueError:
            continue

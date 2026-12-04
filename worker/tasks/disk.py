"""Disk forensics tasks (The Sleuth Kit)."""

from __future__ import annotations

import base64
import re
import uuid
from pathlib import Path

import imaging
from analyzers.tsk_analyzer import TSKAnalyzer
from app.core.config import settings
from app.core.database import SessionLocal
from app.models.evidence import Evidence
from celery_app import celery
from tasks._runner import run_analysis

# Hard ceiling regardless of what the caller requests (bounds memory + payload).
_MAX_EXTRACT_BYTES = 8 * 1024 * 1024

# Keyword-search budgets.
_SEARCH_PER_FILE = 4 * 1024 * 1024
_SEARCH_MAX_FILES = 5000
_SEARCH_TOTAL_BUDGET = 1024 * 1024 * 1024
_SEARCH_MATCH_CAP = 500  # max matches counted per file


def _evidence_image(evidence_id: str) -> tuple[str | None, dict]:
    """Resolve an evidence UUID to its (raw-converted, cached) image path."""
    db = SessionLocal()
    try:
        ev = db.get(Evidence, uuid.UUID(evidence_id))
        if ev is None or not ev.storage_uri:
            return None, {"error": "evidence not found"}
        evidence_path = Path(ev.storage_uri)
    finally:
        db.close()
    cache_dir = Path(settings.ARTIFACTS_DIR) / "_raw"
    image_path, diag = imaging.prepare_raw_image(evidence_path, cache_dir)
    if diag.get("converted_to_raw") is False:
        return None, {"error": "could not read image (ewfexport failed)",
                      "detail": diag.get("ewfexport_stderr", "")}
    return image_path, {}


def _snippet(text: str, start: int, end: int, pad: int = 48) -> str:
    s = re.sub(r"\s+", " ", text[max(0, start - pad): end + pad]).strip()
    return s[:200]


@celery.task(name="tasks.disk.run", bind=False)
def run(job_id: str) -> dict:
    return run_analysis(job_id, TSKAnalyzer)


@celery.task(name="tasks.disk.extract", bind=False)
def extract(evidence_id: str, inode: str, offset: int | None = None, max_bytes: int = 1048576) -> dict:
    """Extract one file's content from a disk image by inode (icat).

    Returns base64-encoded bytes so the result rides the JSON result backend.
    Reuses the cached raw export for E01/EWF images.
    """
    max_bytes = max(1, min(int(max_bytes), _MAX_EXTRACT_BYTES))
    image_path, err = _evidence_image(evidence_id)
    if err:
        return {**err, "size": 0, "content_b64": "", "truncated": False}

    data, truncated = imaging.extract_file_bytes(image_path, inode, offset, max_bytes)
    return {
        "size": len(data),
        "truncated": truncated,
        "content_b64": base64.b64encode(data).decode("ascii"),
    }


@celery.task(name="tasks.disk.istat", bind=False)
def istat(evidence_id: str, inode: str, offset: int | None = None) -> dict:
    """Full TSK metadata (istat) for one file inode."""
    image_path, err = _evidence_image(evidence_id)
    if err:
        return {"error": err["error"], "text": err.get("detail", "")}
    return {"text": imaging.istat_metadata(image_path, inode, offset)}


@celery.task(name="tasks.disk.search", bind=False)
def search(
    evidence_id: str,
    query: str,
    mode: str = "literal",
    scope: str = "content",
    offset: int | None = None,
    max_results: int = 500,
) -> dict:
    """Keyword/regex search across a disk image — by filename or by file content.

    * ``scope="filename"`` matches the path of every listed entry.
    * ``scope="content"`` icat-reads candidate files and matches their bytes.
    * ``mode="literal"`` is a case-insensitive substring; ``mode="regex"`` is a
      Python regex (case-insensitive). Results carry a snippet + match count.
    """
    image_path, err = _evidence_image(evidence_id)
    if err:
        return {"error": err["error"], "detail": err.get("detail", ""), "results": []}

    max_results = max(1, min(int(max_results), 5000))
    if mode == "regex":
        try:
            pat = re.compile(query, re.IGNORECASE)
        except re.error as exc:
            return {"error": f"invalid regex: {exc}", "results": []}
    else:
        pat = re.compile(re.escape(query), re.IGNORECASE)

    files = imaging.list_files(image_path, offset)

    if scope == "filename":
        results = []
        for f in files:
            if pat.search(f["path"]):
                results.append(
                    {"path": f["path"], "inode": f["inode"], "size": f["size"],
                     "deleted": f["deleted"], "count": None, "snippet": None}
                )
                if len(results) >= max_results:
                    break
        return {"results": results, "scanned": len(files), "truncated": len(results) >= max_results}

    # content / regex over bytes — prioritise deleted, then small files.
    cands = [f for f in files if f["type"] == "file" and (f["size"] or f["deleted"])]
    cands.sort(key=lambda f: (0 if f["deleted"] else 1, f["size"] or 0))

    results = []
    scanned = spent = 0
    for f in cands:
        if len(results) >= max_results or scanned >= _SEARCH_MAX_FILES or spent >= _SEARCH_TOTAL_BUDGET:
            break
        try:
            data, _trunc = imaging.extract_file_bytes(image_path, f["inode"], offset, _SEARCH_PER_FILE)
        except Exception:  # noqa: BLE001 - one unreadable file shouldn't abort the search
            continue
        if not data:
            continue
        scanned += 1
        spent += len(data)
        text = data.decode("latin-1", "replace")
        count = 0
        first = None
        for m in pat.finditer(text):
            count += 1
            if first is None:
                first = _snippet(text, m.start(), m.end())
            if count >= _SEARCH_MATCH_CAP:
                break
        if count:
            results.append(
                {"path": f["path"], "inode": f["inode"], "size": f["size"],
                 "deleted": f["deleted"], "count": count, "snippet": first}
            )
    return {"results": results, "scanned": scanned, "truncated": len(results) >= max_results}

"""Evidence ingest: initialize upload, stream chunks, finalize → hashing.

Security notes (see SecurityGuide.md):
  * Format is validated against a per-type allow-list, server-side.
  * Size is capped by ``MAX_EVIDENCE_SIZE``.
  * Chunks are streamed to a write-once path; nothing is buffered in memory.
  * Hashing + the move to immutable storage happen in the worker, not the request.
"""

from __future__ import annotations

import re
import uuid

from celery.exceptions import TimeoutError as CeleryTimeoutError
from fastapi import APIRouter, Depends, Query, Request, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.api.v1.endpoints.cases import get_case_for_user
from app.core.config import settings
from app.core.database import get_db
from app.core.exceptions import ConflictError, EvidentiaError, NotFoundError
from app.models.evidence import CustodyEvent, Evidence, EvidenceStatus
from app.models.user import User
from app.schemas.evidence import CustodyEventRead, EvidenceCreate, EvidenceRead
from app.services import audit, storage
from app.services import jobs as job_service

router = APIRouter()

# TSK inode addresses: digits with optional "-" type/id parts, e.g. "16-128-1".
_INODE_RE = re.compile(r"^\d+(-\d+)*$")
# An ordered-fragment filename (e.g. "disk.E02", "disk.002"). Must start with an
# alphanumeric and contain only safe filename characters — no path separators,
# no leading dot — so it can never escape the evidence directory.
_SEGMENT_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,254}$")
_MAX_VIEW_BYTES = 8 * 1024 * 1024
# Volatility plugin path: "windows.pslist.PsList", "timeliner.Timeliner"…
_PLUGIN_RE = re.compile(r"^[a-z][a-z0-9_]*(\.[A-Za-z0-9_]+){1,4}$")
# tshark field/column name, e.g. "tcp.port", "_ws.col.Info".
_NET_FIELD_RE = re.compile(r"^(_ws\.col\.[A-Za-z]+|[A-Za-z0-9_][A-Za-z0-9_.]*)$")
_FOLLOW_PROTOS = {"tcp", "udp", "http", "tls"}
_EXPORT_PROTOS = {"http", "smb", "tftp", "imf", "dicom", "ftp-data"}


def _get_evidence_for_user(db: Session, evidence_id: uuid.UUID, user: User) -> Evidence:
    ev = db.get(Evidence, evidence_id)
    if not ev:
        raise NotFoundError("Evidence not found")
    get_case_for_user(db, ev.case_id, user)  # authorizes via the parent case
    return ev


@router.post("/cases/{case_id}/evidence", response_model=EvidenceRead, status_code=201)
def init_upload(
    case_id: uuid.UUID,
    payload: EvidenceCreate,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Evidence:
    get_case_for_user(db, case_id, user, write=True)
    if payload.size_bytes > settings.MAX_EVIDENCE_SIZE:
        raise EvidentiaError("Evidence exceeds maximum allowed size")
    try:
        payload.validate_format()
    except ValueError as exc:
        raise EvidentiaError(str(exc)) from exc

    ev = Evidence(
        case_id=case_id,
        label=payload.label,
        evidence_type=payload.evidence_type,
        format=payload.format,
        size_bytes=payload.size_bytes,
        status=EvidenceStatus.uploading,
        uploaded_by=user.id,
    )
    db.add(ev)
    db.flush()
    ev.storage_uri = str(storage.evidence_path(case_id, ev.id, f"{ev.label}.{ev.format}"))
    audit.record(
        db,
        action="evidence.init",
        actor_id=user.id,
        resource_type="evidence",
        resource_id=ev.id,
        ip_address=request.client.host if request.client else None,
        extra={"label": ev.label, "evidence_type": ev.evidence_type, "format": ev.format},
    )
    db.commit()
    db.refresh(ev)
    return ev


@router.put("/evidence/{evidence_id}/chunk", status_code=204)
async def upload_chunk(
    evidence_id: uuid.UUID,
    chunk: UploadFile,
    segment: str | None = Query(
        default=None,
        max_length=255,
        description=(
            "Filename of this fragment when the image is an ordered segment set "
            "(e.g. 'disk.E02' for an EWF set, 'disk.002' for a raw/dd split). "
            "Send every chunk of a given segment with the same value; omit "
            "entirely for a single-file upload."
        ),
    ),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> None:
    ev = _get_evidence_for_user(db, evidence_id, user)
    if ev.status != EvidenceStatus.uploading:
        raise ConflictError("Evidence is not in the uploading state")
    if segment is not None:
        if not _SEGMENT_RE.match(segment):
            raise EvidentiaError("Invalid segment filename")
        filename = segment
    else:
        filename = f"{ev.label}.{ev.format}"
    dest = storage.evidence_path(ev.case_id, ev.id, filename)
    storage.ensure_parent(dest)
    # Append-stream the chunk; large files never fully enter memory. Each segment
    # accumulates in its own file under the evidence directory; the worker stitches
    # the ordered set into one logical image at hash/analysis time.
    with dest.open("ab") as fh:
        while data := await chunk.read(settings.UPLOAD_CHUNK_SIZE):
            fh.write(data)


@router.post("/evidence/{evidence_id}/complete", response_model=EvidenceRead)
def complete_upload(
    evidence_id: uuid.UUID,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Evidence:
    ev = _get_evidence_for_user(db, evidence_id, user)
    if ev.status != EvidenceStatus.uploading:
        raise ConflictError("Evidence already finalized")
    ev.status = EvidenceStatus.verifying
    audit.record(
        db, action="evidence.complete", actor_id=user.id, resource_type="evidence", resource_id=ev.id
    )
    db.commit()
    # Hashing + immutable placement + first custody entry happen in the worker.
    job_service.enqueue_hashing(ev.id)
    db.refresh(ev)
    return ev


@router.get("/cases/{case_id}/evidence", response_model=list[EvidenceRead])
def list_evidence(
    case_id: uuid.UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> list[Evidence]:
    get_case_for_user(db, case_id, user)
    return list(
        db.execute(
            select(Evidence)
            .where(Evidence.case_id == case_id)
            .order_by(Evidence.created_at.desc())
        ).scalars()
    )


@router.get("/evidence/{evidence_id}", response_model=EvidenceRead)
def get_evidence(
    evidence_id: uuid.UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> Evidence:
    return _get_evidence_for_user(db, evidence_id, user)


@router.delete("/evidence/{evidence_id}", status_code=204)
def delete_evidence(
    evidence_id: uuid.UUID,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> None:
    """Delete an evidence item and its jobs/findings (cascade) and stored files.

    Permitted in any state — including ``uploading``/``verifying`` — so a stuck or
    mistaken upload can always be removed.
    """
    ev = db.get(Evidence, evidence_id)
    if not ev:
        raise NotFoundError("Evidence not found")
    get_case_for_user(db, ev.case_id, user, write=True)
    case_id = ev.case_id
    audit.record(
        db,
        action="evidence.delete",
        actor_id=user.id,
        resource_type="evidence",
        resource_id=evidence_id,
        extra={"label": ev.label, "status": ev.status.value},
    )
    db.delete(ev)  # cascades to jobs/findings/custody
    db.commit()
    storage.remove_evidence_files(case_id, evidence_id)


@router.get("/evidence/{evidence_id}/file")
def get_file_content(
    evidence_id: uuid.UUID,
    inode: str = Query(..., description="TSK inode address, e.g. 16-128-1"),
    offset: int | None = Query(default=None, description="Partition start sector"),
    name: str | None = Query(default=None, description="File path/name (for the audit log)"),
    max_bytes: int = Query(default=1_048_576, ge=1, le=_MAX_VIEW_BYTES),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Stream one file's content out of a disk image by inode (Autopsy-style view).

    Returns ``{size, truncated, content_b64}``. The worker runs ``icat`` against the
    (cached, raw-converted) image; the API just authorizes and relays.
    """
    ev = _get_evidence_for_user(db, evidence_id, user)
    if not _INODE_RE.match(inode):
        raise EvidentiaError("Invalid inode address")
    if offset is not None and offset < 0:
        raise EvidentiaError("Invalid partition offset")
    extra = {"inode": inode}
    if name:
        extra["filename"] = name[:512]
    audit.record(
        db, action="evidence.view_file", actor_id=user.id,
        resource_type="evidence", resource_id=ev.id, extra=extra,
    )
    db.commit()
    try:
        result = job_service.extract_disk_file(ev.id, inode, offset, max_bytes)
    except CeleryTimeoutError as exc:
        raise EvidentiaError("File extraction timed out") from exc
    if result.get("error"):
        raise EvidentiaError(result.get("detail") or result["error"])
    return result


@router.get("/evidence/{evidence_id}/file-metadata")
def get_file_metadata(
    evidence_id: uuid.UUID,
    inode: str = Query(..., description="TSK inode address, e.g. 16-128-1"),
    offset: int | None = Query(default=None, description="Partition start sector"),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Full TSK metadata (istat) for one file — attributes, runs, all timestamps."""
    ev = _get_evidence_for_user(db, evidence_id, user)
    if not _INODE_RE.match(inode):
        raise EvidentiaError("Invalid inode address")
    if offset is not None and offset < 0:
        raise EvidentiaError("Invalid partition offset")
    try:
        result = job_service.istat_disk_file(ev.id, inode, offset)
    except CeleryTimeoutError as exc:
        raise EvidentiaError("Metadata lookup timed out") from exc
    if result.get("error"):
        raise EvidentiaError(result.get("text") or result["error"])
    return result


@router.get("/evidence/{evidence_id}/search")
def search_disk_image(
    evidence_id: uuid.UUID,
    query: str = Query(..., min_length=1, max_length=512, description="Keyword or regex"),
    mode: str = Query("literal", pattern="^(literal|regex)$"),
    scope: str = Query("content", pattern="^(filename|content)$"),
    offset: int | None = Query(default=None, description="Partition start sector"),
    max_results: int = Query(default=500, ge=1, le=5000),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Search a disk image by filename, content keyword, or content regex.

    Returns ``{results, scanned, truncated}``. The worker lists files and (for
    content scopes) icat-reads candidates; the API authorizes, validates the
    regex, and relays.
    """
    ev = _get_evidence_for_user(db, evidence_id, user)
    if offset is not None and offset < 0:
        raise EvidentiaError("Invalid partition offset")
    if mode == "regex":
        try:
            re.compile(query)
        except re.error as exc:
            raise EvidentiaError(f"Invalid regex: {exc}") from exc
    audit.record(
        db, action="evidence.search", actor_id=user.id,
        resource_type="evidence", resource_id=ev.id,
        extra={"query": query[:256], "mode": mode, "scope": scope},
    )
    db.commit()
    try:
        result = job_service.search_disk(ev.id, query, mode, scope, offset, max_results)
    except CeleryTimeoutError as exc:
        raise EvidentiaError("Search timed out") from exc
    if result.get("error"):
        raise EvidentiaError(result.get("detail") or result["error"])
    return result


@router.get("/evidence/{evidence_id}/net/packets")
def net_packets(
    evidence_id: uuid.UUID,
    filter: str = Query(default="", max_length=1024, description="tshark display filter"),
    columns: list[str] | None = Query(default=None, description="Extra column field names"),
    limit: int = Query(default=5000, ge=1, le=50000),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Wireshark-style packet list with a real display filter + optional columns."""
    ev = _get_evidence_for_user(db, evidence_id, user)
    for c in columns or []:
        if not _NET_FIELD_RE.match(c):
            raise EvidentiaError(f"Invalid column name: {c}")
    try:
        result = job_service.net_packets(ev.id, filter, columns, limit)
    except CeleryTimeoutError as exc:
        raise EvidentiaError("Packet query timed out") from exc
    if result.get("error"):
        raise EvidentiaError(result["error"])
    return result


@router.get("/evidence/{evidence_id}/net/packet")
def net_packet_detail(
    evidence_id: uuid.UUID,
    number: int = Query(..., ge=0, description="Frame number"),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Full per-packet dissection tree (the Wireshark detail pane)."""
    ev = _get_evidence_for_user(db, evidence_id, user)
    try:
        result = job_service.net_packet_detail(ev.id, number)
    except CeleryTimeoutError as exc:
        raise EvidentiaError("Packet dissection timed out") from exc
    if result.get("error"):
        raise EvidentiaError(result["error"])
    return result


@router.get("/evidence/{evidence_id}/net/follow")
def net_follow(
    evidence_id: uuid.UUID,
    proto: str = Query(..., description="tcp|udp|http|tls"),
    stream: int = Query(..., ge=0, description="Stream index"),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Reassemble a conversation (Follow … Stream)."""
    ev = _get_evidence_for_user(db, evidence_id, user)
    if proto not in _FOLLOW_PROTOS:
        raise EvidentiaError("Unsupported follow protocol")
    try:
        result = job_service.net_follow(ev.id, proto, stream)
    except CeleryTimeoutError as exc:
        raise EvidentiaError("Follow-stream timed out") from exc
    if result.get("error"):
        raise EvidentiaError(result["error"])
    return result


@router.get("/evidence/{evidence_id}/net/export")
def net_export(
    evidence_id: uuid.UUID,
    proto: str = Query(..., description="http|smb|tftp|imf|dicom|ftp-data"),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Export transferred objects/artifacts (Wireshark's Export Objects)."""
    ev = _get_evidence_for_user(db, evidence_id, user)
    if proto not in _EXPORT_PROTOS:
        raise EvidentiaError("Unsupported export protocol")
    audit.record(
        db, action="evidence.net_export", actor_id=user.id,
        resource_type="evidence", resource_id=ev.id, extra={"proto": proto},
    )
    db.commit()
    try:
        result = job_service.net_export(ev.id, proto)
    except CeleryTimeoutError as exc:
        raise EvidentiaError("Object export timed out") from exc
    if result.get("error"):
        raise EvidentiaError(result["error"])
    return result


@router.get("/evidence/{evidence_id}/memory-plugin")
def run_memory_plugin(
    evidence_id: uuid.UUID,
    plugin: str = Query(..., description="Volatility plugin, e.g. windows.cmdscan.CmdScan"),
    pid: int | None = Query(default=None, description="Restrict to a process (if supported)"),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Run ANY Volatility 3 plugin on demand against this memory image.

    Returns ``{rows, total, truncated}``. The worker runs the plugin; the API
    authorizes, validates the plugin name, and relays.
    """
    ev = _get_evidence_for_user(db, evidence_id, user)
    if not _PLUGIN_RE.match(plugin):
        raise EvidentiaError("Invalid plugin name")
    if pid is not None and pid < 0:
        raise EvidentiaError("Invalid PID")
    audit.record(
        db, action="evidence.memory_plugin", actor_id=user.id,
        resource_type="evidence", resource_id=ev.id, extra={"plugin": plugin},
    )
    db.commit()
    try:
        result = job_service.run_memory_plugin(ev.id, plugin, pid)
    except CeleryTimeoutError as exc:
        raise EvidentiaError("Plugin run timed out") from exc
    if result.get("error"):
        raise EvidentiaError(result["error"])
    return result


@router.get("/evidence/{evidence_id}/custody", response_model=list[CustodyEventRead])
def get_custody(
    evidence_id: uuid.UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> list[CustodyEvent]:
    _get_evidence_for_user(db, evidence_id, user)
    return list(
        db.execute(
            select(CustodyEvent)
            .where(CustodyEvent.evidence_id == evidence_id)
            .order_by(CustodyEvent.created_at)
        ).scalars()
    )

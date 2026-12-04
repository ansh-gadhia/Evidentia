"""Case management: CRUD, membership, notes, audit trail."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_role
from app.core.database import get_db
from app.core.exceptions import ConflictError, NotFoundError, PermissionDeniedError
from app.models.audit import AuditLog
from app.models.case import (
    Case,
    CaseAccess,
    CaseMember,
    CaseStatus,
    Note,
    normalize_case_role,
)
from app.models.evidence import Evidence
from app.models.finding import Finding, Indicator, Severity
from app.models.job import AnalysisJob
from app.models.report import Report
from app.models.user import User
from app.schemas.audit import AuditRead
from app.schemas.case import (
    CaseCreate,
    CaseMemberCreate,
    CaseMemberRead,
    CaseMemberUpdate,
    CaseRead,
    CaseUpdate,
    NoteCreate,
    NoteRead,
)
from app.services import audit, storage

router = APIRouter()


def _member_role(db: Session, case_id: uuid.UUID, user_id: uuid.UUID) -> str | None:
    """The raw stored ``case_role`` for a user on a case, or None if not shared."""
    return db.execute(
        select(CaseMember.case_role).where(
            CaseMember.case_id == case_id, CaseMember.user_id == user_id
        )
    ).scalar_one_or_none()


def get_case_for_user(
    db: Session, case_id: uuid.UUID, user: User, *, write: bool = False, manage: bool = False
) -> Case:
    """Fetch a case the user may access, or raise. Enforces object-level RBAC.

    Access is layered on top of the account-wide roles:

    * **admin / superuser** — unconditional full control.
    * **owner** — full control of their case, including sharing and lifecycle.
    * **editor** (shared) — read + contribute (``write``).
    * **viewer** (shared) — read only.

    ``write`` requires editor-or-better; ``manage`` (sharing + lifecycle) is
    owner-only. A user with no access gets a 404 that hides the case's existence.
    """
    case = db.get(Case, case_id)
    if not case:
        raise NotFoundError("Case not found")
    if user.is_superuser or "admin" in user.role_names:
        return case
    is_owner = case.owner_id == user.id
    role = None if is_owner else _member_role(db, case_id, user.id)
    if not is_owner and role is None:
        raise NotFoundError("Case not found")  # don't reveal existence
    if manage and not is_owner:
        raise PermissionDeniedError("Only the case owner can manage this case")
    if write and not is_owner and normalize_case_role(role) != CaseAccess.editor.value:
        raise PermissionDeniedError("Editing this case requires editor access")
    return case


def _access_for(case: Case, user: User, role: str | None) -> str:
    """The requesting user's effective access label for a case."""
    if user.is_superuser or "admin" in user.role_names:
        return "admin"
    if case.owner_id == user.id:
        return "owner"
    return normalize_case_role(role)


def _annotate_access(db: Session, case: Case, user: User) -> Case:
    """Stamp the transient ``access`` attribute used by ``CaseRead`` for one case."""
    if user.is_superuser or "admin" in user.role_names or case.owner_id == user.id:
        case.access = _access_for(case, user, None)
    else:
        case.access = _access_for(case, user, _member_role(db, case.id, user.id))
    return case


def _next_case_number(db: Session) -> str:
    year = datetime.now(UTC).year
    count = db.execute(
        select(func.count()).select_from(Case).where(Case.number.like(f"CASE-{year}-%"))
    ).scalar_one()
    return f"CASE-{year}-{count + 1:04d}"


@router.get("", response_model=list[CaseRead])
def list_cases(db: Session = Depends(get_db), user: User = Depends(get_current_user)) -> list[Case]:
    if user.is_superuser or "admin" in user.role_names:
        cases = list(db.execute(select(Case)).scalars().all())
        for case in cases:
            case.access = "admin"
        return cases
    stmt = (
        select(Case)
        .outerjoin(CaseMember, CaseMember.case_id == Case.id)
        .where((Case.owner_id == user.id) | (CaseMember.user_id == user.id))
        .distinct()
    )
    cases = list(db.execute(stmt).scalars().all())
    # One query for all the caller's memberships, so labelling is not N+1.
    role_by_case = dict(
        db.execute(
            select(CaseMember.case_id, CaseMember.case_role).where(
                CaseMember.user_id == user.id
            )
        ).all()
    )
    for case in cases:
        case.access = _access_for(case, user, role_by_case.get(case.id))
    return cases


@router.post("", response_model=CaseRead, status_code=201)
def create_case(
    payload: CaseCreate,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(require_role("lead_analyst", "analyst")),
) -> Case:
    case = Case(
        number=_next_case_number(db),
        title=payload.title,
        description=payload.description,
        classification=payload.classification,
        owner_id=user.id,
    )
    db.add(case)
    db.flush()
    audit.record(
        db,
        action="case.create",
        actor_id=user.id,
        resource_type="case",
        resource_id=case.id,
        ip_address=request.client.host if request.client else None,
        extra={"number": case.number},
    )
    db.commit()
    db.refresh(case)
    case.access = "owner"
    return case


@router.get("/{case_id}", response_model=CaseRead)
def get_case(
    case_id: uuid.UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> Case:
    return _annotate_access(db, get_case_for_user(db, case_id, user), user)


@router.patch("/{case_id}", response_model=CaseRead)
def update_case(
    case_id: uuid.UUID,
    payload: CaseUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Case:
    # Editing metadata is an editor action; changing lifecycle status is
    # owner-only (mirrors the dedicated close/reopen endpoints).
    case = get_case_for_user(db, case_id, user, write=True, manage=payload.status is not None)
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(case, field, value)
    audit.record(db, action="case.update", actor_id=user.id, resource_type="case", resource_id=case.id)
    db.commit()
    db.refresh(case)
    return _annotate_access(db, case, user)


@router.post("/{case_id}/close", response_model=CaseRead)
def close_case(
    case_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Case:
    """Mark a case closed (investigation complete). Reversible via /reopen."""
    case = get_case_for_user(db, case_id, user, manage=True)
    case.status = CaseStatus.closed
    audit.record(
        db,
        action="case.close",
        actor_id=user.id,
        resource_type="case",
        resource_id=case.id,
        ip_address=request.client.host if request.client else None,
        extra={"number": case.number},
    )
    db.commit()
    db.refresh(case)
    return _annotate_access(db, case, user)


@router.post("/{case_id}/reopen", response_model=CaseRead)
def reopen_case(
    case_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Case:
    """Reopen a previously closed case (returns it to the open state)."""
    case = get_case_for_user(db, case_id, user, manage=True)
    case.status = CaseStatus.open
    audit.record(
        db,
        action="case.reopen",
        actor_id=user.id,
        resource_type="case",
        resource_id=case.id,
        ip_address=request.client.host if request.client else None,
        extra={"number": case.number},
    )
    db.commit()
    db.refresh(case)
    return _annotate_access(db, case, user)


@router.delete("/{case_id}", status_code=204)
def delete_case(
    case_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> None:
    """Delete a case and all its evidence, jobs, findings, and reports (cascade)."""
    case = get_case_for_user(db, case_id, user, manage=True)
    number = case.number
    audit.record(
        db,
        action="case.delete",
        actor_id=user.id,
        resource_type="case",
        resource_id=case_id,
        ip_address=request.client.host if request.client else None,
        extra={"number": number},
    )
    db.delete(case)  # ON DELETE CASCADE removes evidence/jobs/findings/reports
    db.commit()
    storage.remove_case_data(case_id)


def _member_read(user: User, access_level: str, *, is_owner: bool = False) -> CaseMemberRead:
    return CaseMemberRead(
        user_id=user.id,
        email=user.email,
        full_name=user.full_name,
        access_level=access_level,
        is_owner=is_owner,
    )


@router.get("/{case_id}/members", response_model=list[CaseMemberRead])
def list_members(
    case_id: uuid.UUID,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[CaseMemberRead]:
    """Everyone with access to the case — owner first, then shared collaborators.

    Any member (including viewers) may see the roster; only the owner/admin can
    change it.
    """
    case = get_case_for_user(db, case_id, user)
    rows = list(
        db.execute(select(CaseMember).where(CaseMember.case_id == case_id)).scalars().all()
    )
    ids = {case.owner_id} | {r.user_id for r in rows}
    users = {u.id: u for u in db.execute(select(User).where(User.id.in_(ids))).scalars()}

    result: list[CaseMemberRead] = []
    owner = users.get(case.owner_id)
    if owner:
        result.append(_member_read(owner, "owner", is_owner=True))
    members = [
        _member_read(users[r.user_id], normalize_case_role(r.case_role))
        for r in rows
        if r.user_id in users and r.user_id != case.owner_id
    ]
    result.extend(sorted(members, key=lambda m: m.email))
    return result


@router.post("/{case_id}/members", status_code=201, response_model=CaseMemberRead)
def add_member(
    case_id: uuid.UUID,
    payload: CaseMemberCreate,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> CaseMemberRead:
    """Share a case with a user (owner/admin only). Re-sharing updates the level."""
    case = get_case_for_user(db, case_id, user, manage=True)
    target = db.get(User, payload.user_id)
    if not target or not target.is_active:
        raise NotFoundError("User not found")
    if target.id == case.owner_id:
        raise ConflictError("The case owner already has full access")

    level = payload.access_level.value
    existing = db.execute(
        select(CaseMember).where(
            CaseMember.case_id == case.id, CaseMember.user_id == target.id
        )
    ).scalar_one_or_none()
    if existing:
        existing.case_role = level  # upsert: sharing again just changes the level
        action = "case.member.update"
    else:
        db.add(CaseMember(case_id=case.id, user_id=target.id, case_role=level))
        action = "case.member.add"
    audit.record(
        db,
        action=action,
        actor_id=user.id,
        resource_type="case",
        resource_id=case.id,
        ip_address=request.client.host if request.client else None,
        extra={"member": str(target.id), "email": target.email, "level": level},
    )
    db.commit()
    return _member_read(target, level)


@router.patch("/{case_id}/members/{member_id}", response_model=CaseMemberRead)
def update_member(
    case_id: uuid.UUID,
    member_id: uuid.UUID,
    payload: CaseMemberUpdate,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> CaseMemberRead:
    """Change a collaborator's access level (owner/admin only)."""
    case = get_case_for_user(db, case_id, user, manage=True)
    member = db.execute(
        select(CaseMember).where(
            CaseMember.case_id == case.id, CaseMember.user_id == member_id
        )
    ).scalar_one_or_none()
    if not member:
        raise NotFoundError("This user is not a member of the case")
    member.case_role = payload.access_level.value
    audit.record(
        db,
        action="case.member.update",
        actor_id=user.id,
        resource_type="case",
        resource_id=case.id,
        ip_address=request.client.host if request.client else None,
        extra={"member": str(member_id), "level": member.case_role},
    )
    db.commit()
    target = db.get(User, member_id)
    return _member_read(target, member.case_role) if target else CaseMemberRead(
        user_id=member_id, email="", access_level=member.case_role
    )


@router.delete("/{case_id}/members/{member_id}", status_code=204)
def remove_member(
    case_id: uuid.UUID,
    member_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> None:
    """Stop sharing a case with a collaborator (owner/admin only)."""
    case = get_case_for_user(db, case_id, user, manage=True)
    member = db.execute(
        select(CaseMember).where(
            CaseMember.case_id == case.id, CaseMember.user_id == member_id
        )
    ).scalar_one_or_none()
    if not member:
        raise NotFoundError("This user is not a member of the case")
    db.delete(member)
    audit.record(
        db,
        action="case.member.remove",
        actor_id=user.id,
        resource_type="case",
        resource_id=case.id,
        ip_address=request.client.host if request.client else None,
        extra={"member": str(member_id)},
    )
    db.commit()


@router.get("/{case_id}/audit", response_model=list[AuditRead])
def case_audit(
    case_id: uuid.UUID,
    limit: int = 200,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[AuditLog]:
    """Audit trail for a case and its child resources (evidence, jobs, reports)."""
    case = get_case_for_user(db, case_id, user)
    child_ids: set[uuid.UUID] = {case.id}
    for model in (Evidence, AnalysisJob, Report):
        ids = db.execute(select(model.id).where(model.case_id == case_id)).scalars().all()
        child_ids.update(ids)
    stmt = (
        select(AuditLog)
        .where(AuditLog.resource_id.in_(child_ids))
        .order_by(AuditLog.created_at.desc())
        .limit(min(limit, 1000))
    )
    rows = list(db.execute(stmt).scalars())

    # Resolve UUIDs to human-readable labels so the trail reads as "who did what".
    actor_ids = {r.actor_id for r in rows if r.actor_id}
    emails = (
        dict(db.execute(select(User.id, User.email).where(User.id.in_(actor_ids))).all())
        if actor_ids
        else {}
    )
    labels: dict[uuid.UUID, str] = {case.id: f"case “{case.title}”"}
    for ev_id, ev_label in db.execute(
        select(Evidence.id, Evidence.label).where(Evidence.case_id == case_id)
    ).all():
        labels[ev_id] = ev_label
    for job_id, job_mod in db.execute(
        select(AnalysisJob.id, AnalysisJob.module).where(AnalysisJob.case_id == case_id)
    ).all():
        labels[job_id] = f"{job_mod.value} job"

    return [
        AuditRead(
            id=r.id,
            actor_id=r.actor_id,
            actor_email=emails.get(r.actor_id),
            action=r.action,
            resource_type=r.resource_type,
            resource_id=r.resource_id,
            resource_label=labels.get(r.resource_id),
            ip_address=r.ip_address,
            extra=r.extra,
            created_at=r.created_at,
        )
        for r in rows
    ]


@router.get("/{case_id}/summary")
def case_summary(
    case_id: uuid.UUID,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """A condensed, all-in-one overview of everything revealed in the case.

    Aggregates are computed server-side (no raw dumps shipped) so the Summary tab
    stays lightweight even on huge cases.
    """
    case = get_case_for_user(db, case_id, user)

    def _count_query(stmt) -> dict:
        return {str(getattr(k, "value", k)): v for k, v in db.execute(stmt).all()}

    # Findings: counts by severity and by category.
    sev = _count_query(
        select(Finding.severity, func.count())
        .where(Finding.case_id == case_id)
        .group_by(Finding.severity)
    )
    cat = _count_query(
        select(Finding.category, func.count())
        .where(Finding.case_id == case_id)
        .group_by(Finding.category)
    )

    def _module_total(prefix: str) -> int:
        return sum(v for k, v in cat.items() if k.startswith(prefix))

    # Disk: per-filesystem highlights pulled straight from the finding payload.
    disk_fs = []
    for partition, fsmeta, counts in db.execute(
        select(
            Finding.data["partition"].astext,
            Finding.data["filesystem"],
            Finding.data["counts"],
        ).where(Finding.case_id == case_id, Finding.category == "disk.filesystem")
    ).all():
        c = counts or {}
        disk_fs.append(
            {
                "partition": partition or "whole image",
                "fs_type": (fsmeta or {}).get("File System Type", "?"),
                "total": c.get("total", 0),
                "user": c.get("user", 0),
                "deleted": c.get("deleted", 0),
                "recycle_bin": c.get("recycle_bin", 0),
            }
        )

    # Memory: detected OS + key counts.
    mem_os = db.execute(
        select(Finding.data["Value"].astext).where(
            Finding.case_id == case_id,
            Finding.category == "memory.info",
            Finding.title.like("Detected OS%"),
        ).limit(1)
    ).scalar()
    memory = {
        "os": mem_os,
        "processes": cat.get("memory.pslist", 0),
        "connections": cat.get("memory.netscan", 0) + cat.get("memory.netstat", 0),
        "services": cat.get("memory.svcscan", 0),
        "suspicious": sum(
            cat.get(f"memory.{p}", 0)
            for p in ("malfind", "ssdt", "callbacks", "check_syscall", "check_modules")
        ),
        "plugin_errors": cat.get("memory.plugin_error", 0),
    }

    # Sensitive data (PII / secrets) found inside files on disk.
    pii_counts: dict[str, int] = {}
    pii_files = 0
    for (cats,) in db.execute(
        select(Finding.data["categories"]).where(
            Finding.case_id == case_id, Finding.category == "disk.sensitive"
        )
    ).all():
        if not cats:
            continue
        pii_files += 1
        for k, v in cats.items():
            pii_counts[k] = pii_counts.get(k, 0) + int(v)

    # IOCs by type.
    iocs = _count_query(
        select(Indicator.ioc_type, func.count())
        .join(Finding, Indicator.finding_id == Finding.id)
        .where(Finding.case_id == case_id)
        .group_by(Indicator.ioc_type)
    )

    # Top notable findings (high/critical) — summarized, deduped by title.
    seen: set[str] = set()
    highlights = []
    for s, c, t in db.execute(
        select(Finding.severity, Finding.category, Finding.title)
        .where(Finding.case_id == case_id, Finding.severity.in_([Severity.high, Severity.critical]))
        .order_by(Finding.created_at.desc())
        .limit(200)
    ).all():
        if t in seen:
            continue
        seen.add(t)
        highlights.append({"severity": s.value, "category": c, "title": t})
        if len(highlights) >= 25:
            break

    jobs = db.execute(
        select(AnalysisJob.module, AnalysisJob.status).where(AnalysisJob.case_id == case_id)
    ).all()
    evidence = db.execute(select(Evidence).where(Evidence.case_id == case_id)).scalars().all()

    return {
        "case": {"title": case.title, "number": case.number, "status": case.status.value},
        "evidence": {
            "count": len(evidence),
            "items": [
                {
                    "label": e.label,
                    "type": e.evidence_type,
                    "format": e.format,
                    "size_bytes": e.size_bytes,
                    "status": e.status.value,
                    "verified": bool(e.sha256),
                }
                for e in evidence
            ],
        },
        "jobs": {
            "total": len(jobs),
            "by_status": _tally(j.status.value for j in jobs),
            "by_module": _tally(j.module.value for j in jobs),
        },
        "findings": {
            "total": sum(sev.values()),
            "by_severity": sev,
            "modules": {
                "disk": _module_total("disk."),
                "memory": _module_total("memory."),
                "network": _module_total("network."),
                "yara": _module_total("yara."),
            },
        },
        "disk": {"filesystems": disk_fs},
        "sensitive": {
            "files": pii_files,
            "total": sum(pii_counts.values()),
            "by_kind": pii_counts,
        },
        "memory": memory,
        "network": {
            "conversations": cat.get("network.conversation", 0),
            "dns": cat.get("network.dns", 0),
            "http": cat.get("network.http", 0),
            "tls": cat.get("network.tls", 0),
            "credentials": cat.get("network.credential", 0),
            "files": cat.get("network.file", 0),
        },
        "yara": {"matches": cat.get("yara.match", 0)},
        "iocs": {"total": sum(iocs.values()), "by_type": iocs},
        "highlights": highlights,
    }


def _tally(values) -> dict:
    out: dict[str, int] = {}
    for v in values:
        out[v] = out.get(v, 0) + 1
    return out


@router.get("/{case_id}/notes", response_model=list[NoteRead])
def list_notes(
    case_id: uuid.UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> list[Note]:
    get_case_for_user(db, case_id, user)
    return list(
        db.execute(select(Note).where(Note.case_id == case_id).order_by(Note.created_at)).scalars()
    )


@router.post("/{case_id}/notes", response_model=NoteRead, status_code=201)
def add_note(
    case_id: uuid.UUID,
    payload: NoteCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Note:
    case = get_case_for_user(db, case_id, user, write=True)
    note = Note(case_id=case.id, author_id=user.id, body=payload.body)
    db.add(note)
    db.commit()
    db.refresh(note)
    return note

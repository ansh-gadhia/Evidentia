"""Chain-of-custody integrity tests (DB-backed)."""

from __future__ import annotations

import uuid

from sqlalchemy.orm import Session

from app.models.case import Case
from app.models.evidence import Evidence, EvidenceType
from app.models.user import User
from app.services import chain_of_custody as coc


def _make_evidence(db: Session, user: User) -> Evidence:
    case = Case(number=f"CASE-TEST-{uuid.uuid4().hex[:6]}", title="t", owner_id=user.id)
    db.add(case)
    db.flush()
    ev = Evidence(
        case_id=case.id,
        label="disk",
        evidence_type=EvidenceType.disk_image,
        format="e01",
        uploaded_by=user.id,
    )
    db.add(ev)
    db.flush()
    return ev


def test_custody_chain_is_valid_when_intact(db_session: Session, superuser: User) -> None:
    ev = _make_evidence(db_session, superuser)
    coc.append_event(db_session, evidence_id=ev.id, action="acquired", actor_id=superuser.id)
    coc.append_event(db_session, evidence_id=ev.id, action="analyzed", actor_id=superuser.id)
    assert coc.verify_chain(db_session, ev.id) is True


def test_custody_chain_detects_tampering(db_session: Session, superuser: User) -> None:
    ev = _make_evidence(db_session, superuser)
    e1 = coc.append_event(db_session, evidence_id=ev.id, action="acquired", actor_id=superuser.id)
    coc.append_event(db_session, evidence_id=ev.id, action="analyzed", actor_id=superuser.id)
    # Tamper with a historical entry.
    e1.action = "transferred"
    db_session.flush()
    assert coc.verify_chain(db_session, ev.id) is False

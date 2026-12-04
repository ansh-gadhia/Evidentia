"""YARA custom-rule management: list, create (validated), update, delete, validate."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.api.v1.endpoints.cases import get_case_for_user
from app.core.database import get_db
from app.core.exceptions import EvidentiaError, NotFoundError
from app.models.user import User
from app.models.yara import CustomRule
from app.schemas.yara import (
    CustomRuleCreate,
    CustomRuleRead,
    CustomRuleUpdate,
    RuleValidation,
)
from app.services import audit
from app.services.yara_rules import validate_source

router = APIRouter(prefix="/yara/rules", tags=["yara"])


@router.post("/validate", response_model=RuleValidation)
def validate_rule(
    payload: dict, _user: User = Depends(get_current_user)
) -> RuleValidation:
    """Compile a rule source without saving it; returns validity + any error."""
    source = str(payload.get("source", ""))
    valid, error = validate_source(source)
    return RuleValidation(valid=valid, error=error)


@router.get("", response_model=list[CustomRuleRead])
def list_rules(
    case_id: uuid.UUID | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[CustomRule]:
    """List rules visible for scanning: global rules + (optionally) a case's rules."""
    stmt = select(CustomRule)
    if case_id is not None:
        get_case_for_user(db, case_id, user)
        stmt = stmt.where(or_(CustomRule.case_id.is_(None), CustomRule.case_id == case_id))
    else:
        stmt = stmt.where(CustomRule.case_id.is_(None))
    return list(db.execute(stmt.order_by(CustomRule.name)).scalars())


@router.post("", response_model=CustomRuleRead, status_code=201)
def create_rule(
    payload: CustomRuleCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> CustomRule:
    valid, error = validate_source(payload.source)
    if not valid:
        raise EvidentiaError(f"Invalid YARA rule: {error}")
    if payload.case_id is not None:
        get_case_for_user(db, payload.case_id, user, write=True)
    rule = CustomRule(
        name=payload.name,
        description=payload.description,
        source=payload.source,
        enabled=payload.enabled,
        case_id=payload.case_id,
        created_by=user.id,
    )
    db.add(rule)
    db.flush()
    audit.record(
        db, action="yara.rule.create", actor_id=user.id, resource_type="custom_rule", resource_id=rule.id
    )
    db.commit()
    db.refresh(rule)
    return rule


@router.patch("/{rule_id}", response_model=CustomRuleRead)
def update_rule(
    rule_id: uuid.UUID,
    payload: CustomRuleUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> CustomRule:
    rule = db.get(CustomRule, rule_id)
    if not rule:
        raise NotFoundError("Rule not found")
    if rule.case_id is not None:
        get_case_for_user(db, rule.case_id, user, write=True)
    if payload.source is not None:
        valid, error = validate_source(payload.source)
        if not valid:
            raise EvidentiaError(f"Invalid YARA rule: {error}")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(rule, field, value)
    db.commit()
    db.refresh(rule)
    return rule


@router.delete("/{rule_id}", status_code=204)
def delete_rule(
    rule_id: uuid.UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> None:
    rule = db.get(CustomRule, rule_id)
    if not rule:
        raise NotFoundError("Rule not found")
    if rule.case_id is not None:
        get_case_for_user(db, rule.case_id, user, write=True)
    db.delete(rule)
    audit.record(
        db, action="yara.rule.delete", actor_id=user.id, resource_type="custom_rule", resource_id=rule_id
    )
    db.commit()

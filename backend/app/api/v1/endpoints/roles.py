"""Role & permission administration (admin-only) — the RBAC control surface."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import require_superuser
from app.core.database import get_db
from app.core.exceptions import ConflictError, NotFoundError, PermissionDeniedError
from app.core.permissions import catalog_as_dicts, validate_permissions
from app.models.user import Role, User, user_roles
from app.schemas.user import PermissionInfo, RoleCreate, RoleRead, RoleUpdate
from app.services import audit

router = APIRouter()


def _user_counts(db: Session) -> dict[uuid.UUID, int]:
    rows = db.execute(
        select(user_roles.c.role_id, func.count()).group_by(user_roles.c.role_id)
    ).all()
    return {rid: count for rid, count in rows}


def _to_read(role: Role, user_count: int | None = None) -> RoleRead:
    data = RoleRead.model_validate(role)
    data.user_count = user_count
    return data


def _require_valid_permissions(permissions: list[str]) -> None:
    unknown = validate_permissions(permissions)
    if unknown:
        raise ConflictError(f"Unknown permission(s): {', '.join(unknown)}")


@router.get("/permissions", response_model=list[PermissionInfo])
def list_permissions(_: User = Depends(require_superuser)) -> list[dict[str, str]]:
    """The catalog of assignable permissions, grouped for the role editor."""
    return catalog_as_dicts()


@router.get("", response_model=list[RoleRead])
def list_roles(db: Session = Depends(get_db), _: User = Depends(require_superuser)) -> list[RoleRead]:
    counts = _user_counts(db)
    roles = db.execute(select(Role).order_by(Role.name)).scalars().all()
    return [_to_read(r, counts.get(r.id, 0)) for r in roles]


@router.post("", response_model=RoleRead, status_code=201)
def create_role(
    payload: RoleCreate,
    request: Request,
    db: Session = Depends(get_db),
    admin: User = Depends(require_superuser),
) -> RoleRead:
    name = payload.name.strip().lower()
    _require_valid_permissions(payload.permissions)
    if db.execute(select(Role).where(Role.name == name)).scalar_one_or_none():
        raise ConflictError("A role with this name already exists")
    role = Role(name=name, description=payload.description, permissions=payload.permissions)
    db.add(role)
    db.flush()
    audit.record(
        db,
        action="role.create",
        actor_id=admin.id,
        resource_type="role",
        resource_id=role.id,
        ip_address=request.client.host if request.client else None,
        extra={"name": role.name},
    )
    db.commit()
    db.refresh(role)
    return _to_read(role, 0)


@router.patch("/{role_id}", response_model=RoleRead)
def update_role(
    role_id: uuid.UUID,
    payload: RoleUpdate,
    request: Request,
    db: Session = Depends(get_db),
    admin: User = Depends(require_superuser),
) -> RoleRead:
    role = db.get(Role, role_id)
    if not role:
        raise NotFoundError("Role not found")
    if role.is_system:
        # Built-in roles are referenced by name in code; their capabilities are fixed.
        raise PermissionDeniedError("Built-in roles cannot be modified")
    if payload.description is not None:
        role.description = payload.description
    if payload.permissions is not None:
        _require_valid_permissions(payload.permissions)
        role.permissions = payload.permissions
    audit.record(
        db,
        action="role.update",
        actor_id=admin.id,
        resource_type="role",
        resource_id=role.id,
        ip_address=request.client.host if request.client else None,
        extra={"name": role.name},
    )
    db.commit()
    db.refresh(role)
    counts = _user_counts(db)
    return _to_read(role, counts.get(role.id, 0))


@router.delete("/{role_id}", status_code=204)
def delete_role(
    role_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_db),
    admin: User = Depends(require_superuser),
) -> None:
    role = db.get(Role, role_id)
    if not role:
        raise NotFoundError("Role not found")
    if role.is_system:
        raise PermissionDeniedError("Built-in roles cannot be deleted")
    assigned = _user_counts(db).get(role.id, 0)
    if assigned:
        raise ConflictError(
            f"Role is assigned to {assigned} user(s); reassign them before deleting"
        )
    name = role.name
    audit.record(
        db,
        action="role.delete",
        actor_id=admin.id,
        resource_type="role",
        resource_id=role_id,
        ip_address=request.client.host if request.client else None,
        extra={"name": name},
    )
    db.delete(role)
    db.commit()

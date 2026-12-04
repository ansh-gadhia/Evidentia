"""User administration (admin-only)."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Request
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_superuser
from app.core.database import get_db
from app.core.exceptions import ConflictError, NotFoundError
from app.core.security import hash_password
from app.models.user import Role, User, user_roles
from app.schemas.user import UserCreate, UserDirectoryEntry, UserRead, UserUpdate
from app.services import audit

router = APIRouter()


def _resolve_roles(db: Session, names: list[str]) -> list[Role]:
    """Map role names to Role rows, rejecting any that don't exist."""
    if not names:
        return []
    roles = db.execute(select(Role).where(Role.name.in_(names))).scalars().all()
    found = {r.name for r in roles}
    missing = [n for n in names if n not in found]
    if missing:
        raise ConflictError(f"Unknown role(s): {', '.join(missing)}")
    return list(roles)


def _active_admin_count(db: Session) -> int:
    """Number of active accounts that still hold administrative access.

    Guards against locking the appliance out: an account is an admin if it is a
    superuser or carries the ``admin`` role.
    """
    admin_role_users = (
        select(user_roles.c.user_id)
        .join(Role, Role.id == user_roles.c.role_id)
        .where(Role.name == "admin")
    )
    stmt = select(func.count()).select_from(User).where(
        User.is_active.is_(True),
        or_(User.is_superuser.is_(True), User.id.in_(admin_role_users)),
    )
    return db.execute(stmt).scalar_one()


def _assert_admin_remains(db: Session) -> None:
    """Flush pending changes and refuse to leave the system without an admin."""
    db.flush()
    if _active_admin_count(db) < 1:
        raise ConflictError(
            "This change would remove the last active administrator"
        )


@router.get("", response_model=list[UserRead])
def list_users(db: Session = Depends(get_db), _: User = Depends(require_superuser)) -> list[User]:
    return list(db.execute(select(User).order_by(User.email)).scalars().all())


@router.post("", response_model=UserRead, status_code=201)
def create_user(
    payload: UserCreate,
    request: Request,
    db: Session = Depends(get_db),
    admin: User = Depends(require_superuser),
) -> User:
    if db.execute(select(User).where(User.email == payload.email)).scalar_one_or_none():
        raise ConflictError("A user with this email already exists")
    user = User(
        email=payload.email,
        hashed_password=hash_password(payload.password),
        full_name=payload.full_name,
        roles=_resolve_roles(db, payload.role_names),
    )
    db.add(user)
    db.flush()
    audit.record(
        db,
        action="user.create",
        actor_id=admin.id,
        resource_type="user",
        resource_id=user.id,
        ip_address=request.client.host if request.client else None,
        extra={"email": user.email, "roles": payload.role_names},
    )
    db.commit()
    db.refresh(user)
    return user


@router.get("/directory", response_model=list[UserDirectoryEntry])
def user_directory(
    db: Session = Depends(get_db), _: User = Depends(get_current_user)
) -> list[User]:
    """Active users as a lightweight picker source (id/email/name only).

    Any authenticated user may read this so a non-admin case owner can choose
    collaborators to share a case with.
    """
    return list(
        db.execute(select(User).where(User.is_active.is_(True)).order_by(User.email))
        .scalars()
        .all()
    )


@router.get("/{user_id}", response_model=UserRead)
def get_user(
    user_id: uuid.UUID, db: Session = Depends(get_db), _: User = Depends(require_superuser)
) -> User:
    user = db.get(User, user_id)
    if not user:
        raise NotFoundError("User not found")
    return user


@router.patch("/{user_id}", response_model=UserRead)
def update_user(
    user_id: uuid.UUID,
    payload: UserUpdate,
    request: Request,
    db: Session = Depends(get_db),
    admin: User = Depends(require_superuser),
) -> User:
    user = db.get(User, user_id)
    if not user:
        raise NotFoundError("User not found")
    if user.id == admin.id and payload.is_active is False:
        raise ConflictError("You cannot deactivate your own account")

    if payload.full_name is not None:
        user.full_name = payload.full_name
    if payload.is_active is not None:
        user.is_active = payload.is_active
    if payload.password is not None:
        user.hashed_password = hash_password(payload.password)
    if payload.role_names is not None:
        user.roles = _resolve_roles(db, payload.role_names)

    # Any change touching admin standing must leave at least one admin behind.
    if payload.is_active is not None or payload.role_names is not None:
        _assert_admin_remains(db)

    changed = payload.model_dump(exclude_unset=True, exclude={"password"})
    if payload.password is not None:
        changed["password"] = "reset"
    audit.record(
        db,
        action="user.update",
        actor_id=admin.id,
        resource_type="user",
        resource_id=user.id,
        ip_address=request.client.host if request.client else None,
        extra={"email": user.email, "changed": changed},
    )
    db.commit()
    db.refresh(user)
    return user


@router.delete("/{user_id}", status_code=204)
def deactivate_user(
    user_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_db),
    admin: User = Depends(require_superuser),
) -> None:
    user = db.get(User, user_id)
    if not user:
        raise NotFoundError("User not found")
    if user.id == admin.id:
        raise ConflictError("You cannot deactivate your own account")
    user.is_active = False  # soft-delete: preserve audit/custody references
    _assert_admin_remains(db)
    audit.record(
        db,
        action="user.deactivate",
        actor_id=admin.id,
        resource_type="user",
        resource_id=user.id,
        ip_address=request.client.host if request.client else None,
        extra={"email": user.email},
    )
    db.commit()

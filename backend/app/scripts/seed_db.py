"""Idempotently seed default roles and the first superuser.

Run inside the API container:  python -m app.scripts.seed_db
"""

from __future__ import annotations

from app.core.config import settings
from app.core.database import SessionLocal
from app.core.logging import get_logger
from app.core.security import hash_password
from app.models.user import Role, User

logger = get_logger(__name__)

DEFAULT_ROLES: dict[str, list[str]] = {
    "admin": ["*"],
    "lead_analyst": ["case:*", "evidence:*", "job:*", "finding:*", "report:*", "member:manage"],
    "analyst": ["case:read", "evidence:write", "job:create", "finding:write", "report:create"],
    "viewer": ["case:read", "evidence:read", "finding:read", "report:read"],
}


def seed() -> None:
    db = SessionLocal()
    try:
        roles: dict[str, Role] = {}
        for name, perms in DEFAULT_ROLES.items():
            role = db.query(Role).filter(Role.name == name).one_or_none()
            if role is None:
                role = Role(name=name, description=name.replace("_", " ").title(), permissions=perms)
                db.add(role)
                logger.info("seed.role.created", role=name)
            else:
                role.permissions = perms
            roles[name] = role
        db.flush()

        admin = db.query(User).filter(User.email == settings.FIRST_SUPERUSER_EMAIL).one_or_none()
        if admin is None:
            admin = User(
                email=settings.FIRST_SUPERUSER_EMAIL,
                hashed_password=hash_password(settings.FIRST_SUPERUSER_PASSWORD),
                full_name="Evidentia Administrator",
                is_active=True,
                is_superuser=True,
                roles=[roles["admin"]],
            )
            db.add(admin)
            logger.info("seed.superuser.created", email=settings.FIRST_SUPERUSER_EMAIL)
        else:
            logger.info("seed.superuser.exists", email=settings.FIRST_SUPERUSER_EMAIL)

        db.commit()
        logger.info("seed.complete")
    finally:
        db.close()


if __name__ == "__main__":
    seed()

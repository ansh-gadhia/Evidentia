"""create the user_sessions table (login sessions / login log)

Server-side record behind each token pair: source IP, device, activity, and
revocation state. A fresh DB built from ORM metadata (migration 0001
``create_all``) already has the table, so this is a no-op there (``checkfirst``);
it only does real work on a database that predates session tracking.

Revision ID: 0004_user_sessions
Revises: 0003_settings
Create Date: 2026-07-09
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0004_user_sessions"
down_revision: str | None = "0003_settings"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    from app.models.session import UserSession

    bind = op.get_bind()
    UserSession.__table__.create(bind=bind, checkfirst=True)


def downgrade() -> None:
    from app.models.session import UserSession

    bind = op.get_bind()
    UserSession.__table__.drop(bind=bind, checkfirst=True)

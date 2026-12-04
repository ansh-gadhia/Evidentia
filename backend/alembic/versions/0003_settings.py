"""create the app_settings table (admin-managed server settings)

Stores admin-managed key/values (e.g. the VirusTotal API key for the malware
module). A fresh DB created from ORM metadata (migration 0001 ``create_all``)
already has the table, so this is a no-op there (``checkfirst``); it only does real
work on a database that predates the settings store.

Revision ID: 0003_settings
Revises: 0002_malware_scans
Create Date: 2026-06-12
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0003_settings"
down_revision: str | None = "0002_malware_scans"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    from app.models.setting import Setting

    bind = op.get_bind()
    Setting.__table__.create(bind=bind, checkfirst=True)


def downgrade() -> None:
    from app.models.setting import Setting

    bind = op.get_bind()
    Setting.__table__.drop(bind=bind, checkfirst=True)

"""Admin-managed integration settings (VirusTotal + MalwareBazaar API keys).

Keys are write-only over the API: reads expose only the alias + a masked hint, never
the value. Multiple keys per provider can be configured (e.g. several free keys) and
the worker rotates through them. The worker reads the values directly from the DB.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_superuser
from app.core.database import get_db
from app.core.exceptions import EvidentiaError, NotFoundError
from app.models.setting import KEY_PROVIDERS, SETTING_MB_AUTH_KEYS, SETTING_VT_API_KEYS
from app.models.user import User
from app.schemas.setting import IntegrationStatus, KeyCreate, KeyInfo
from app.services import audit
from app.services import settings as settings_service

router = APIRouter(prefix="/settings", tags=["settings"])


def _mask(key: str) -> str:
    return f"••••{key[-4:]}" if len(key) >= 4 else "••••"


def _info(entry: dict) -> KeyInfo:
    return KeyInfo(
        id=str(entry["id"]), alias=str(entry.get("alias") or "Key"), hint=_mask(str(entry["key"]))
    )


def _status(db: Session) -> IntegrationStatus:
    return IntegrationStatus(
        virustotal_keys=[_info(k) for k in settings_service.get_keys(db, SETTING_VT_API_KEYS)],
        malwarebazaar_keys=[_info(k) for k in settings_service.get_keys(db, SETTING_MB_AUTH_KEYS)],
    )


def _setting_key(provider: str) -> str:
    key = KEY_PROVIDERS.get(provider)
    if key is None:
        raise EvidentiaError(f"Unknown provider: {provider}")
    return key


@router.get("/integrations", response_model=IntegrationStatus)
def get_integrations(
    db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> IntegrationStatus:
    """Configured integrations (aliases + masked hints only, never the keys)."""
    return _status(db)


@router.post("/integrations/{provider}/keys", response_model=KeyInfo, status_code=201)
def add_key(
    provider: str,
    payload: KeyCreate,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(require_superuser),
) -> KeyInfo:
    """Add an API key (with an optional alias) for a provider. Admin only."""
    setting_key = _setting_key(provider)
    entry = settings_service.add_key(db, setting_key, payload.alias, payload.key, actor_id=user.id)
    audit.record(
        db,
        action="settings.key.add",
        actor_id=user.id,
        resource_type="settings",
        ip_address=request.client.host if request.client else None,
        extra={"provider": provider, "alias": entry["alias"]},
    )
    db.commit()
    return _info(entry)


@router.delete("/integrations/{provider}/keys/{key_id}", status_code=204)
def remove_key(
    provider: str,
    key_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(require_superuser),
) -> None:
    """Remove an API key by id for a provider. Admin only."""
    setting_key = _setting_key(provider)
    if not settings_service.remove_key(db, setting_key, key_id, actor_id=user.id):
        raise NotFoundError("Key not found")
    audit.record(
        db, action="settings.key.remove", actor_id=user.id, resource_type="settings",
        extra={"provider": provider},
    )
    db.commit()

"""Read/write helpers for admin-managed server settings (key/value).

API-key integrations (VirusTotal, MalwareBazaar) store a JSON array of
``{id, alias, key}`` under their setting key, so multiple keys can be added (e.g.
several free keys) and the worker can rotate past per-key rate limits.
"""

from __future__ import annotations

import json
import uuid

from sqlalchemy.orm import Session

from app.models.setting import Setting


def get_value(db: Session, key: str) -> str | None:
    """Return a setting's value, or None if unset/empty."""
    row = db.get(Setting, key)
    value = row.value if row else None
    return value or None


def set_value(
    db: Session, key: str, value: str | None, *, actor_id: uuid.UUID | None = None
) -> None:
    """Upsert a setting. An empty/None value clears it."""
    clean = (value or "").strip() or None
    row = db.get(Setting, key)
    if row is None:
        row = Setting(key=key)
        db.add(row)
    row.value = clean
    row.updated_by = actor_id


# ── API-key lists (multiple keys, each with an alias) ─────────────────────────


def get_keys(db: Session, setting_key: str) -> list[dict]:
    """All configured keys for a provider as ``[{id, alias, key}]`` (empty if none)."""
    raw = get_value(db, setting_key)
    if not raw:
        return []
    try:
        data = json.loads(raw)
    except (ValueError, TypeError):
        return []
    return [k for k in data if isinstance(k, dict) and k.get("key")]


def key_values(db: Session, setting_key: str) -> list[str]:
    """Just the raw keys (for the worker)."""
    return [str(k["key"]) for k in get_keys(db, setting_key) if k.get("key")]


def add_key(
    db: Session, setting_key: str, alias: str, key: str, *, actor_id: uuid.UUID | None = None
) -> dict:
    """Append a key (with an optional alias) and return the stored entry."""
    keys = get_keys(db, setting_key)
    entry = {
        "id": uuid.uuid4().hex,
        "alias": (alias or "").strip()[:64] or f"Key {len(keys) + 1}",
        "key": key.strip(),
    }
    keys.append(entry)
    set_value(db, setting_key, json.dumps(keys), actor_id=actor_id)
    return entry


def remove_key(
    db: Session, setting_key: str, key_id: str, *, actor_id: uuid.UUID | None = None
) -> bool:
    """Remove a key by id; return True if something was removed."""
    keys = get_keys(db, setting_key)
    remaining = [k for k in keys if k.get("id") != key_id]
    if len(remaining) == len(keys):
        return False
    set_value(db, setting_key, json.dumps(remaining), actor_id=actor_id)
    return True

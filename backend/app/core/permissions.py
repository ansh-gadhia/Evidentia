"""Canonical RBAC permission catalog and evaluation helpers.

A role owns a flat list of permission strings (stored as JSONB on ``roles``).
Permissions are ``"<resource>:<action>"`` pairs. Two wildcards are supported:

* ``"*"``            — grants everything (the built-in ``admin`` role).
* ``"<resource>:*"`` — grants every action on one resource (e.g. ``case:*``).

Keeping the catalog here — rather than in a migration — means new permissions can
be introduced by editing this file and re-seeding, with no schema change.
"""

from __future__ import annotations

from dataclasses import dataclass

WILDCARD = "*"

# Roles created by ``app.scripts.seed_db`` and referenced by name in code
# (e.g. ``require_role("lead_analyst")``). They are protected from edits and
# deletion so the appliance can't be locked into a broken authorization state.
SYSTEM_ROLE_NAMES: frozenset[str] = frozenset(
    {"admin", "lead_analyst", "analyst", "viewer"}
)


@dataclass(frozen=True)
class Permission:
    """One assignable permission, grouped for presentation in the admin UI."""

    key: str
    group: str
    description: str


# The order here is the order the admin UI renders permissions within a group.
PERMISSION_CATALOG: tuple[Permission, ...] = (
    # ── Cases ────────────────────────────────────────────────────────────--
    Permission("case:read", "Cases", "View cases the user is a member of"),
    Permission("case:write", "Cases", "Create and edit cases"),
    Permission("case:manage", "Cases", "Delete cases and manage all cases"),
    Permission("member:manage", "Cases", "Add or remove case members"),
    # ── Evidence ─────────────────────────────────────────────────────────--
    Permission("evidence:read", "Evidence", "View and download evidence"),
    Permission("evidence:write", "Evidence", "Upload and manage evidence"),
    # ── Analysis ─────────────────────────────────────────────────────────--
    Permission("job:create", "Analysis", "Run analysis jobs"),
    Permission("job:manage", "Analysis", "Cancel and manage running jobs"),
    Permission("finding:read", "Analysis", "View findings and indicators"),
    Permission("finding:write", "Analysis", "Triage and edit findings"),
    # ── Reports ──────────────────────────────────────────────────────────--
    Permission("report:read", "Reports", "View generated reports"),
    Permission("report:create", "Reports", "Generate reports"),
    # ── YARA ─────────────────────────────────────────────────────────────--
    Permission("yara:read", "YARA", "View YARA rules"),
    Permission("yara:write", "YARA", "Author and manage YARA rules"),
    # ── Administration ───────────────────────────────────────────────────--
    Permission("user:manage", "Administration", "Create and manage user accounts"),
    Permission("role:manage", "Administration", "Create and manage roles"),
    Permission("session:manage", "Administration", "View login logs and revoke user sessions"),
    Permission("settings:manage", "Administration", "Manage integrations and settings"),
)

# Every distinct resource prefix — used to accept ``"<resource>:*"`` wildcards.
_RESOURCES: frozenset[str] = frozenset(p.key.split(":", 1)[0] for p in PERMISSION_CATALOG)

# The complete set of permission strings a role is allowed to hold.
VALID_PERMISSIONS: frozenset[str] = (
    frozenset(p.key for p in PERMISSION_CATALOG)
    | frozenset(f"{r}:{WILDCARD}" for r in _RESOURCES)
    | {WILDCARD}
)


def validate_permissions(permissions: list[str]) -> list[str]:
    """Return any requested permission strings that are not in the catalog."""
    return [p for p in permissions if p not in VALID_PERMISSIONS]


def permission_granted(granted: set[str], needed: str) -> bool:
    """Does a set of held permissions satisfy the ``needed`` permission?

    Honours the global (``*``) and per-resource (``resource:*``) wildcards.
    """
    if WILDCARD in granted or needed in granted:
        return True
    resource = needed.split(":", 1)[0]
    return f"{resource}:{WILDCARD}" in granted


def catalog_as_dicts() -> list[dict[str, str]]:
    """Serialize the catalog for the API / frontend permission picker."""
    return [{"key": p.key, "group": p.group, "description": p.description} for p in PERMISSION_CATALOG]

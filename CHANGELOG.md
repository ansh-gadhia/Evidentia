# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- **Case sharing (per-case access control)** — object-level RBAC layered on top
  of the account-wide roles:
  - A case is private to its **owner** (and system admins) until shared. The
    owner shares it with specific users as a **Viewer** (read-only) or **Editor**
    (upload evidence, run analysis, edit findings/notes). Users with no grant
    can't see the case at all.
  - New **Sharing** tab on the case workspace: manage collaborators (share,
    change level, remove) with a searchable user picker; viewers/editors see a
    read-only roster. A view-only banner and owner-only lifecycle controls
    (share/close/reopen/delete) make each person's rights obvious.
  - Enforced server-side at the single case choke-point (`get_case_for_user`)
    across every child resource (evidence, jobs, findings, reports, YARA, notes)
    with read/write/manage tiers; a non-member gets a 404 that hides the case's
    existence. New API: `GET/POST/PATCH/DELETE /cases/{id}/members` and
    `GET /users/directory`. No schema migration (reuses `case_members`).
- **Role-based access control & user management** — a full **Access Control**
  admin section (admin-only) for provisioning the team:
  - Users: list, create (email + temporary password + role assignment), edit
    (name, roles, password reset), and deactivate/reactivate accounts. Accounts
    are soft-deactivated so audit and chain-of-custody references are preserved.
  - Roles & permissions: view the four built-in roles (`admin`, `lead_analyst`,
    `analyst`, `viewer`) and create/edit/delete **custom roles** from a grouped
    permission catalog. Built-in roles are protected from edits and deletion.
  - Permissions are wildcard-aware (`*`, `resource:*`); a shared catalog
    (`app.core.permissions`) drives both the API's `require_permission` guard and
    the frontend role editor. Guardrails prevent removing the last active
    administrator or disabling your own account.
  - New API: `GET/POST/PATCH/DELETE /roles`, `GET /roles/permissions`, and
    hardened `/users` endpoints (role validation + audit records on every change).
    Admin-only nav entry and route are gated client-side and enforced server-side.
- **Segmented / split disk-image support** — an evidence item can now be an
  ordered fragment set, analyzed as one logical image:
  - EWF segment sets (`disk.E01`, `.E02`, …) are stitched by libewf from the
    first segment; raw/dd split sets (`disk.001`, `.002`, … or `.aa`, `.ab`, …)
    are stream-concatenated, in correct numeric/alpha order, into one cached raw
    that every downstream tool (mmls/fls/icat/search) reads unchanged
    (`imaging.resolve_image_files` / `assemble_image`).
  - Hashing covers the whole acquisition (single digest over the ordered parts);
    the custody entry records the segment count.
  - Ingest: `PUT /evidence/{id}/chunk` accepts a `segment` filename so parts land
    side by side; the Evidence panel takes a multi-file selection for a split set.
- **All four analysis modules implemented** end-to-end (analyzer → worker task →
  API → frontend view):
  - Network (TShark): conversations, DNS, HTTP, TLS metadata, IOC extraction.
  - Memory (Volatility 3): OS autodetection, pslist/pstree, dlllist, netscan,
    cmdline, malfind (malware indicators).
  - Disk (The Sleuth Kit): partitions, fsstat metadata, file listing + deleted
    files, mactime timeline.
  - YARA: built-in rulesets, validated custom rules (global & case-scoped),
    scan management.
- **Reporting engine**: HTML (Jinja2) / PDF (WeasyPrint) / JSON with Executive
  Summary, Evidence, Timeline, Findings, Indicators, and Appendices sections,
  rendered asynchronously by the worker.
- New API endpoints: evidence listing, job listing/filtering, case audit trail,
  case timeline, cross-case findings (`/me/findings`), and YARA rule CRUD +
  validation.
- Full frontend: case workspace with Evidence (chunked upload + custody),
  Analysis, Findings, Timeline, YARA Rules, Reports, Notes, and Audit tabs, plus
  per-module dashboards.
- Initial Alembic baseline migration (`0001_initial`).
- Rebranded to **Evidentia — The Forensics Suite** by **Virtual Galaxy**.

### Scaffold (foundation)
- Initial production-grade scaffold: monorepo layout, engineering standards.
- Architecture, API, Developer, Deployment, and Security documentation.
- Backend FastAPI skeleton: config, security, database, models, schemas, API v1.
- Worker Celery skeleton with analyzer adapter interface for TSK, Volatility 3,
  TShark, and YARA.
- Frontend React + TypeScript + Vite + Tailwind + shadcn/ui skeleton.
- Docker Compose (dev + prod) and forensic-tools base image.
- CI/CD workflows: lint, test, build, security scan, release.
- OVA build scaffolding (Packer + cloud-init + systemd).

[Unreleased]: https://github.com/virtual-galaxy/evidentia/compare/main...HEAD

# Implementation Roadmap

This roadmap turns the architecture into an incremental build plan. Each phase is
shippable and testable on its own. **Phases 0–6 are implemented**: the platform
foundation, all four analysis modules (Network, Memory, Disk, YARA), and the
reporting engine. Phase 7 (hardening, performance, OVA signing) is in progress.

---

## Phase 0 — Foundation (this scaffold) ✅

- Monorepo layout, engineering standards, CI/CD, docs.
- Docker Compose (dev + prod), forensic-tools base image.
- Backend skeleton: config, security, DB, models, schemas, API v1 routers, services.
- Worker skeleton: Celery app, `BaseAnalyzer` contract, adapter stubs.
- Frontend skeleton: app shell, theming, routing, typed API client, design system.
- OVA build scaffolding (Packer + cloud-init + systemd).

**Exit criteria:** stack boots, health checks green, auth works, one analyzer
runs end-to-end as a vertical slice.

---

## Phase 1 — Core platform (auth, cases, evidence) ✅

- Full auth: login/refresh/logout, RBAC guards, user & role admin.
- Case CRUD, membership/sharing, per-case audit trail.
- Evidence ingest: chunked upload, hashing task, immutable storage, custody ledger.
- Audit logging middleware wired across all mutations.
- Dashboards: case list, case overview, evidence detail with integrity panel.

**Exit:** an analyst can create a case, upload evidence, see verified hashes and a
custody chain, all audited. Tests cover auth, RBAC, upload, hashing, custody.

---

## Phase 2 — Module 1: Network forensics (TShark) ✅

- `TSharkAnalyzer`: conversations, DNS/HTTP extraction, TLS metadata.
- Suspicious-indicator heuristics + IOC extraction → indicators.
- Frontend: PCAP module page (conversations table, protocol breakdown, IOC list).

**Exit:** upload a PCAP → run job → view conversations/DNS/HTTP/IOCs in the UI.

---

## Phase 3 — Module 2: Memory forensics (Volatility 3) ✅

- `VolatilityAnalyzer`: pslist/pstree, dlllist, netscan, cmdline, malfind.
- OS-profile detection; plugin selection via job params.
- Frontend: process tree visualization, network connections, command-line table,
  malware-indicator highlights.

**Exit:** upload a memory image → run plugin set → explore process tree & netscan.

---

## Phase 4 — Module 3: Disk forensics (The Sleuth Kit) ✅

- `TSKAnalyzer`: `mmls`/`fsstat` partition+FS discovery, `fls` file listing
  (incl. deleted), `icat` extraction, `mactime`-style timeline.
- Frontend: file browser tree, deleted-file view, metadata panel, timeline.

**Exit:** browse an E01/RAW image filesystem, recover a deleted file, view timeline.

---

## Phase 5 — Module 4: YARA ✅

- `YaraAnalyzer`: built-in ruleset + custom-rule upload/validation; scan evidence
  and extracted files; manage scans.
- Frontend: rule manager, scan launcher, match results linked to findings.

**Exit:** run built-in + custom rules against evidence and triage matches.

---

## Phase 6 — Reporting ✅

- Report engine: HTML (Jinja2) → PDF (WeasyPrint/Headless) → JSON.
- Sections: Executive Summary, Evidence, Timeline, Findings, Indicators, Appendices.
- Frontend: report builder (select findings, preview, generate, download).

**Exit:** generate a branded PDF/HTML/JSON case report from curated findings.

---

## Phase 7 — Hardening & release ⏳ (in progress)

- Security pass: pen-test the upload & job paths, finalize seccomp/AppArmor.
- Performance: large-image streaming, worker autoscaling, DB indexing.
- Observability: metrics, structured logs to SIEM, alerting hooks.
- Build, sign, and publish the OVA; write the operator runbook.

**Exit:** tagged `1.0.0` release with a published, hardened OVA.

---

## Future roadmap (post-1.0)

| Theme | Items |
|---|---|
| **More engines** | Plaso (super-timelines), Sigma (detection rules over logs), Hayabusa, bulk_extractor |
| **Integrations** | Velociraptor (live response → evidence), Timesketch (timeline collaboration), MISP (threat intel / IOC enrichment), TheHive |
| **Plugins** | Stable analyzer-plugin SDK + manifest so third parties ship modules without forking |
| **Collaboration** | Real-time case notes, finding assignments, review workflows |
| **Scale** | Distributed workers across nodes, object storage (S3-compatible) for evidence, multi-tenant orgs |
| **Intelligence** | ML-assisted triage, anomaly scoring, automatic IOC correlation across cases |
| **Compliance** | Evidence retention policies, legal-hold, exportable audit packages |

---

## How phases map to PRs

Each phase is broken into vertical slices (DB model + migration → service → API →
worker (if any) → frontend → tests → docs). A slice is one reviewable PR. The
`BaseAnalyzer` contract and the normalized `Finding` schema are stabilized in
Phase 0/2 so later modules add adapters without touching the core.

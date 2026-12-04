<div align="center">

# 🛡️ Evidentia — *The Forensics Suite*

**A modern, web-based Digital Forensics & Incident Response platform by Virtual Galaxy.**
Upload evidence, run automated analysis with industry-standard forensic tools,
and produce court-defensible reports — without ever touching a command line.

[![CI](https://github.com/virtual-galaxy/evidentia/actions/workflows/ci.yml/badge.svg)](./.github/workflows/ci.yml)
[![Security](https://github.com/virtual-galaxy/evidentia/actions/workflows/security.yml/badge.svg)](./.github/workflows/security.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](./LICENSE)
[![Python](https://img.shields.io/badge/python-3.12+-3776AB.svg)](./backend/pyproject.toml)
[![React](https://img.shields.io/badge/react-18-149ECA.svg)](./frontend/package.json)

</div>

> **Status:** Active development. Platform foundation plus all four analysis
> modules (Network, Memory, Disk, YARA) and the Reporting engine are implemented.
> See the [Implementation Roadmap](docs/ImplementationRoadmap.md).

---

## Overview

Evidentia is built for **forensic analysts, incident responders, SOC teams, and
security consultants** who need a repeatable, auditable, multi-user analysis
workflow. It wraps best-in-class open-source forensic tooling
(**The Sleuth Kit**, **Volatility 3**, **TShark**, **YARA**) behind a clean,
dark-mode web console and an asynchronous job engine, so investigators get
results without scripting one-off command lines on a workstation.

The platform ships as a **preconfigured VMware OVA** running on Ubuntu 24.04 LTS,
but is developed and tested as a containerized application stack.

### Design goals

- **Evidence integrity first** — originals are hashed on ingest and never
  modified; everything downstream operates on read-only copies.
- **Auditable** — every state-changing action is recorded in an append-only
  audit log and a per-evidence chain-of-custody ledger.
- **Asynchronous by design** — long-running analysis never blocks the UI.
- **Extensible** — new analysis engines plug in behind a stable analyzer
  interface (Plaso, Sigma, Velociraptor, Timesketch are on the roadmap).
- **Looks like a product** — modeled on the UX quality bar of Splunk, Security
  Onion, Velociraptor, CrowdStrike Falcon, and Microsoft Defender.

---

## Features

| Domain | Capabilities |
|---|---|
| **Case management** | Cases own evidence, findings, notes, reports, and an audit trail |
| **Evidence ingest** | E01, RAW/DD, VMDK, VHD, memory dumps, PCAP/PCAPNG; MD5/SHA1/SHA256 on ingest; chain of custody |
| **Network forensics** (TShark) | Conversations, DNS/HTTP extraction, TLS metadata, suspicious indicators, IOC extraction |
| **Memory forensics** (Volatility 3) | Process tree/list, DLLs, network connections, command lines, malware indicators |
| **Disk forensics** (The Sleuth Kit) | File browser, deleted-file recovery, filesystem timelines, metadata analysis |
| **YARA** | Built-in + custom rules, scan management across evidence |
| **Reporting** | Executive summary, evidence, timeline, findings, indicators, appendices → PDF / HTML / JSON |
| **Security** | JWT auth, role-based access control, audit logging, sandboxed tool execution |

---

## Architecture

```mermaid
flowchart LR
    subgraph Client
        B[Browser — React SPA]
    end
    subgraph Edge
        N[Nginx / TLS + static + reverse proxy]
    end
    subgraph App
        API[FastAPI REST API]
    end
    subgraph Async
        BR[(Redis broker)]
        W[Celery Workers<br/>+ forensic tools]
    end
    subgraph Data
        PG[(PostgreSQL)]
        FS[(Evidence + artifacts<br/>filesystem)]
    end

    B -->|HTTPS| N
    N -->|/api| API
    N -->|/ static| B
    API <--> PG
    API -->|enqueue job| BR
    API -.read-only.-> FS
    BR --> W
    W -->|read evidence| FS
    W -->|write artifacts + results| FS
    W -->|persist findings/status| PG
```

The platform is a **six-layer architecture**: Frontend · API · Worker · Database ·
Storage · Reporting. Each layer is independently scalable and is described in
full — with component, sequence, request-flow, and data-flow diagrams — in
[`docs/Architecture.md`](docs/Architecture.md).

---

## Repository layout

```
evidentia-dfir/
├── frontend/          # React + TS + Vite + Tailwind + shadcn/ui SPA
├── backend/           # FastAPI API: auth, cases, evidence, jobs, reports
├── worker/            # Celery workers + forensic analyzer adapters
├── docker/            # Service Dockerfiles & images (incl. forensic-tools base)
├── infrastructure/    # OVA build (Packer/cloud-init), systemd units
├── scripts/           # Bootstrap, DB seed, maintenance utilities
├── docs/              # MkDocs site: architecture, API, guides, roadmap
├── tests/             # Cross-cutting / e2e tests
├── docker-compose.yml             # Development stack
├── docker-compose.prod.yml        # Production overrides
└── Makefile                       # Task runner (make help)
```

Every directory is explained in [`docs/DeveloperGuide.md`](docs/DeveloperGuide.md#repository-structure).

---

## Quick start (local, Docker)

> **Prerequisites:** Docker Engine 24+, Docker Compose v2, and GNU **make**
> (`sudo apt-get install -y make`). ~8 GB RAM recommended for forensic workloads.

```bash
# 1. Clone and enter
git clone https://github.com/virtual-galaxy/evidentia.git
cd evidentia-dfir

# 2. Create your environment file and edit the secrets
make init          # copies .env.example -> .env
$EDITOR .env       # set SECRET_KEY, POSTGRES_PASSWORD, REDIS_PASSWORD, admin creds

# 3. Build and start the stack
make up            # docker compose up -d --build

# 4. Run database migrations and seed the first admin user + roles
make migrate
make seed

# 5. Open the app
#    UI:        http://localhost:8080
#    API docs:  http://localhost:8080/api/v1/docs
```

Stop with `make down`. Tail logs with `make logs`. See all targets with `make help`.

> A complete, step-by-step bring-up — including the exact order, healthchecks,
> and first-login flow — is in
> [`docs/DeploymentGuide.md`](docs/DeploymentGuide.md).

---

## Local development (without full containerization)

```bash
# Backend
cd backend
python3.12 -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
uvicorn app.main:app --reload

# Frontend
cd frontend
npm install
npm run dev        # http://localhost:5173 (proxies /api -> :8000)
```

Postgres and Redis can still come from compose: `docker compose up -d postgres redis`.
Full workflow, conventions, and how to add an analyzer are in the
[Developer Guide](docs/DeveloperGuide.md).

---

## Development workflow

1. Branch from `main`: `feat/<scope>`, `fix/<scope>`, `docs/<scope>`.
2. `pre-commit install` — Ruff, Black, ESLint, Prettier, gitleaks run on commit.
3. Write tests (Pytest / Vitest). `make test` must pass.
4. Open a PR. CI runs lint → typecheck → test → build → security scan.
5. Conventional Commits; squash-merge. See [CONTRIBUTING.md](CONTRIBUTING.md).

---

## Production deployment

Evidentia targets **Ubuntu 24.04 LTS**, distributed as a **VMware OVA**. The OVA boots
into the production Docker Compose stack behind Nginx with TLS, managed by
systemd. Build the appliance with `make ova`. Full guidance:
[`docs/DeploymentGuide.md`](docs/DeploymentGuide.md) and
[`infrastructure/ova/README.md`](infrastructure/ova/README.md).

---

## Screenshots

> _Placeholders — replace with real captures once the UI modules land._

| Dashboard | Case overview | Memory analysis |
|---|---|---|
| ![Dashboard](docs/assets/screenshots/dashboard.png) | ![Case](docs/assets/screenshots/case.png) | ![Memory](docs/assets/screenshots/memory.png) |

| Network forensics | Disk browser | Report builder |
|---|---|---|
| ![Network](docs/assets/screenshots/network.png) | ![Disk](docs/assets/screenshots/disk.png) | ![Report](docs/assets/screenshots/report.png) |

---

## Documentation

| Document | Contents |
|---|---|
| [Architecture](docs/Architecture.md) | Components, diagrams, data model, request/data flow |
| [API](docs/API.md) | REST structure, versioning, auth flow, errors, OpenAPI |
| [Developer Guide](docs/DeveloperGuide.md) | Setup, conventions, adding analyzers, testing |
| [Deployment Guide](docs/DeploymentGuide.md) | Compose, env strategy, OVA build & ops |
| [Security Guide](docs/SecurityGuide.md) | Threat model & security architecture |
| [Implementation Roadmap](docs/ImplementationRoadmap.md) | Phased build plan + future roadmap |

Build the docs site locally with `make docs` (MkDocs Material on `:8001`).

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
Report vulnerabilities privately per [SECURITY.md](SECURITY.md).

## License

Apache-2.0 — see [LICENSE](LICENSE). Bundled forensic tools retain their own
licenses; review them before redistributing the OVA.

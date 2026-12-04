# Architecture

This document describes the complete system architecture of Evidentia: the
layers, every component, the data model, and the request/data flows. Diagrams are
written in [Mermaid](https://mermaid.js.org/) and render in GitHub and the MkDocs
Material site.

---

## 1. Design philosophy

Evidentia is built around four invariants that shape every architectural decision:

1. **Original evidence is immutable.** Once ingested and hashed, an evidence blob
   is never written to. The API mounts evidence **read-only**; only workers
   produce *derived* artifacts, written to a separate location.
2. **Long work is asynchronous.** Forensic analysis (carving a 1 TB image,
   running a Volatility plugin set) can take minutes to hours. HTTP requests
   enqueue jobs and return immediately; results stream back via polling/SSE.
3. **Separation of duties.** The API never executes forensic binaries. The
   worker never serves HTTP. The browser never talks to anything but the edge.
4. **Auditability over convenience.** Every state change is recorded. The
   chain-of-custody ledger is independent of the mutable application state.

---

## 2. Layered overview

Evidentia is a six-layer system. Each layer is independently deployable and scalable.

```mermaid
flowchart TB
    subgraph L1[Frontend Layer]
        SPA[React SPA<br/>TS · Vite · Tailwind · shadcn/ui]
    end
    subgraph L2[API Layer]
        EDGE[Nginx<br/>TLS · static · reverse proxy]
        API[FastAPI<br/>auth · cases · evidence · jobs · reports]
    end
    subgraph L3[Worker Layer]
        BROKER[(Redis<br/>broker + result backend)]
        CW[Celery Workers]
        AD[Analyzer Adapters<br/>TSK · Vol3 · TShark · YARA]
    end
    subgraph L4[Database Layer]
        PG[(PostgreSQL<br/>relational state + audit)]
    end
    subgraph L5[Storage Layer]
        EV[(Evidence store<br/>immutable, RO to API)]
        ART[(Artifacts store<br/>derived outputs)]
    end
    subgraph L6[Reporting Layer]
        RPT[Report engine<br/>HTML · PDF · JSON]
    end

    SPA --> EDGE --> API
    API --> PG
    API --> EV
    API -->|enqueue| BROKER
    BROKER --> CW --> AD
    AD --> EV
    AD --> ART
    CW --> PG
    API --> RPT
    RPT --> ART
    RPT --> PG
```

### Why these boundaries?

- **Edge (Nginx)** is the only internet-facing surface. It terminates TLS, serves
  the compiled SPA, and reverse-proxies `/api`. This keeps the API container off
  the public network and centralizes rate-limiting and security headers.
- **API (FastAPI)** is stateless and horizontally scalable. It owns validation,
  authn/authz, persistence, and job orchestration — but never runs tools.
- **Worker (Celery)** is where forensic binaries execute. It is the highest-risk
  component (it touches hostile evidence) and is therefore the most isolated:
  no network egress, dropped capabilities, read-only evidence mount.
- **Database (PostgreSQL)** holds all relational state, including the append-only
  audit log and chain-of-custody entries.
- **Storage (filesystem)** separates *immutable evidence* from *derived
  artifacts*. Evidence is RO everywhere except the ingest path; artifacts are
  writable by workers and readable by API/reporting.
- **Reporting** composes findings, timelines, and indicators into HTML/PDF/JSON.

---

## 3. Component diagram

```mermaid
flowchart LR
    subgraph Browser
        UI[SPA Pages]
        QC[TanStack Query cache]
        APICL[Typed API client]
        UI --> QC --> APICL
    end

    APICL -->|HTTPS JSON + JWT| NG[Nginx]

    subgraph Backend[FastAPI process]
        MW[Middleware<br/>CORS · auth · request-id · audit]
        RT[API v1 routers]
        DEP[Dependencies<br/>get_db · get_current_user · require_role]
        SVC[Services<br/>hashing · storage · audit · custody · jobs]
        REPO[CRUD / repositories]
        MW --> RT --> DEP --> SVC --> REPO
    end
    NG --> MW

    REPO <--> ORM[(SQLAlchemy + Alembic)]
    ORM <--> PG[(PostgreSQL)]
    SVC -->|.delay/.apply_async| RB[(Redis)]

    subgraph Worker[Celery process]
        TASK[Tasks<br/>hash · network · memory · disk · yara]
        BASE[BaseAnalyzer<br/>sandbox · timeout · arg-list exec]
        TSK[TSKAnalyzer]
        VOL[VolatilityAnalyzer]
        TSH[TSharkAnalyzer]
        YAR[YaraAnalyzer]
        TASK --> BASE
        BASE --> TSK & VOL & TSH & YAR
    end
    RB --> TASK
    TASK -->|results + status| ORM
    TSK & VOL & TSH & YAR -->|subprocess argv| BIN[[Forensic binaries]]
    BIN --> FS[(Evidence RO / Artifacts RW)]
```

### Component responsibilities

| Component | Responsibility |
|---|---|
| **Typed API client** | One generated/typed wrapper per resource; injects JWT, handles refresh, normalizes errors |
| **Middleware** | CORS, JWT decode, request-id correlation, audit emission, exception → RFC-7807 mapping |
| **Routers (`api/v1`)** | Thin HTTP adapters; validate via Pydantic, delegate to services |
| **Dependencies** | DB session, current user, RBAC enforcement (`require_role`) |
| **Services** | Business logic: hashing, storage placement, audit, custody, job dispatch |
| **CRUD/repositories** | All DB access funneled here; no raw queries in routers |
| **BaseAnalyzer** | The single choke point for executing tools: argv lists only, enforced timeouts, working-dir sandbox, output capture |
| **Analyzer adapters** | Translate a job request into tool invocations and parse output into normalized findings |

---

## 4. Data model (ERD)

```mermaid
erDiagram
    USER ||--o{ USER_ROLE : has
    ROLE ||--o{ USER_ROLE : grants
    USER ||--o{ CASE : "owns / leads"
    USER ||--o{ AUDIT_LOG : performs
    CASE ||--o{ CASE_MEMBER : "shared with"
    USER ||--o{ CASE_MEMBER : member
    CASE ||--o{ EVIDENCE : contains
    CASE ||--o{ NOTE : has
    CASE ||--o{ REPORT : produces
    EVIDENCE ||--o{ CUSTODY_EVENT : "tracked by"
    EVIDENCE ||--o{ ANALYSIS_JOB : "analyzed by"
    ANALYSIS_JOB ||--o{ FINDING : yields
    FINDING ||--o{ INDICATOR : extracts
    REPORT }o--o{ FINDING : includes

    USER {
        uuid id PK
        string email UK
        string hashed_password
        string full_name
        bool is_active
        datetime created_at
    }
    ROLE {
        uuid id PK
        string name UK "admin|lead_analyst|analyst|viewer"
        json permissions
    }
    USER_ROLE {
        uuid user_id FK
        uuid role_id FK
    }
    CASE {
        uuid id PK
        string number UK "auto: CASE-YYYY-NNNN"
        string title
        string status "open|active|on_hold|closed|archived"
        string classification
        uuid owner_id FK
        datetime created_at
    }
    CASE_MEMBER {
        uuid case_id FK
        uuid user_id FK
        string case_role
    }
    EVIDENCE {
        uuid id PK
        uuid case_id FK
        string label
        string evidence_type "disk_image|memory|pcap|file"
        string format "e01|raw|dd|vmdk|vhd|mem|pcap|pcapng"
        bigint size_bytes
        string md5
        string sha1
        string sha256
        string storage_uri
        string status "uploading|verifying|ready|quarantined|error"
        uuid uploaded_by FK
        datetime acquired_at
    }
    CUSTODY_EVENT {
        uuid id PK
        uuid evidence_id FK
        string action "acquired|transferred|accessed|analyzed|exported"
        uuid actor_id FK
        string note
        string prev_hash "chain link"
        string entry_hash
        datetime created_at
    }
    ANALYSIS_JOB {
        uuid id PK
        uuid evidence_id FK
        uuid case_id FK
        string module "network|memory|disk|yara"
        string analyzer "tshark|volatility3|tsk|yara"
        json params
        string celery_task_id
        string status "queued|running|succeeded|failed|cancelled"
        int progress
        uuid created_by FK
        datetime started_at
        datetime finished_at
    }
    FINDING {
        uuid id PK
        uuid job_id FK
        uuid case_id FK
        string category
        string title
        string severity "info|low|medium|high|critical"
        json data
        bool reviewed
        datetime created_at
    }
    INDICATOR {
        uuid id PK
        uuid finding_id FK
        string ioc_type "ip|domain|url|hash|email|mutex|registry"
        string value
        float confidence
    }
    NOTE {
        uuid id PK
        uuid case_id FK
        uuid author_id FK
        text body
        datetime created_at
    }
    REPORT {
        uuid id PK
        uuid case_id FK
        string format "pdf|html|json"
        string status "pending|rendering|ready|failed"
        string storage_uri
        json sections
        uuid generated_by FK
        datetime created_at
    }
    AUDIT_LOG {
        uuid id PK
        uuid actor_id FK
        string action
        string resource_type
        uuid resource_id
        string ip_address
        json metadata
        datetime created_at
    }
```

### Key relationships & rationale

- **User ⇄ Role (many-to-many via `USER_ROLE`)** — RBAC. Permissions are stored
  as a JSON set on the role so new permissions don't require schema migrations.
- **Case → Evidence (1-to-many)** — a case is the unit of work; evidence belongs
  to exactly one case. **Case ⇄ User via `CASE_MEMBER`** allows sharing with a
  per-case role (lead, analyst, observer) independent of global roles.
- **Evidence → CustodyEvent (1-to-many, hash-chained)** — each custody entry
  stores the hash of the previous entry, forming a tamper-evident ledger
  (`entry_hash = H(prev_hash || action || actor || ts || note)`).
- **Evidence → AnalysisJob → Finding → Indicator** — the analysis pipeline.
  A job produces many findings; findings extract many IOCs.
- **Report ⇄ Finding (many-to-many)** — a report curates a selected set of
  findings; a finding may appear in multiple reports.
- **AuditLog** is intentionally *not* foreign-keyed for deletes (`ON DELETE` is
  never cascaded to it) — it must survive deletion of the resources it describes.

---

## 5. Sequence: evidence upload & integrity verification

```mermaid
sequenceDiagram
    actor A as Analyst (SPA)
    participant N as Nginx
    participant API as FastAPI
    participant FS as Evidence Store
    participant DB as PostgreSQL
    participant Q as Redis
    participant W as Worker

    A->>N: POST /evidence (init upload, metadata)
    N->>API: proxied request (+JWT)
    API->>API: authz: can write case?
    API->>DB: create EVIDENCE(status=uploading)
    API-->>A: 201 {evidence_id, upload_url}

    loop chunked upload
        A->>N: PUT chunk
        N->>API: stream chunk
        API->>FS: append to temp (write-once path)
    end

    A->>N: POST /evidence/{id}/complete
    N->>API: finalize
    API->>DB: status=verifying
    API->>Q: enqueue hash_evidence(evidence_id)
    API-->>A: 202 {status: verifying}

    Q->>W: hash_evidence
    W->>FS: stream-read original (RO)
    W->>W: compute MD5 + SHA1 + SHA256
    W->>FS: move to immutable storage_uri
    W->>DB: update hashes, status=ready
    W->>DB: CUSTODY_EVENT(action=acquired, hash-chained)
    A->>N: GET /evidence/{id} (poll)
    N->>API: 
    API-->>A: {status: ready, sha256, ...}
```

**Why hashing runs in the worker, not the request:** hashing a multi-hundred-GB
image is CPU/IO bound and must not occupy an API worker. Verification, the move to
the immutable path, and the first custody entry are a single atomic worker task.

---

## 6. Sequence: analysis job lifecycle

```mermaid
sequenceDiagram
    actor A as Analyst
    participant API as FastAPI
    participant DB as PostgreSQL
    participant Q as Redis
    participant W as Worker
    participant T as Forensic tool

    A->>API: POST /jobs {evidence_id, module, params}
    API->>API: validate params (Pydantic)
    API->>DB: INSERT ANALYSIS_JOB(status=queued)
    API->>Q: analyzer_task.apply_async(job_id)
    API->>DB: AUDIT_LOG(action=job.create)
    API-->>A: 202 {job_id, status=queued}

    Q->>W: deliver task
    W->>DB: status=running, started_at, progress=0
    W->>T: subprocess(argv, cwd=sandbox, timeout)
    Note over W,T: stdout/stderr streamed,<br/>progress updated periodically
    T-->>W: exit 0 + output
    W->>W: parse -> normalized findings + IOCs
    W->>DB: bulk INSERT FINDING/INDICATOR
    W->>DB: status=succeeded, finished_at, progress=100
    W->>DB: CUSTODY_EVENT(action=analyzed)

    loop poll or SSE
        A->>API: GET /jobs/{id}
        API->>DB: read status/progress
        API-->>A: status
    end
    A->>API: GET /cases/{id}/findings
    API-->>A: findings + indicators
```

### Job lifecycle states

```mermaid
stateDiagram-v2
    [*] --> queued
    queued --> running: worker picks up
    queued --> cancelled: user cancels
    running --> succeeded: exit 0 + parsed
    running --> failed: nonzero exit / timeout / parse error
    running --> cancelled: user/operator cancels (SIGTERM)
    failed --> queued: retry (bounded, backoff)
    succeeded --> [*]
    failed --> [*]
    cancelled --> [*]
```

| State | Meaning | Transitions in |
|---|---|---|
| `queued` | Accepted, awaiting a free worker slot | created |
| `running` | Worker executing tool; `progress` 0–100 | worker dequeue |
| `succeeded` | Completed, findings persisted | clean exit + parse |
| `failed` | Nonzero exit, timeout, or parse failure; `error` populated | error/timeout |
| `cancelled` | User or operator aborted | cancel request |

---

## 7. Request flow (end-to-end, authenticated read)

```mermaid
flowchart LR
    U[User action] --> Q1{Query in<br/>TanStack cache?}
    Q1 -- fresh --> R[Render]
    Q1 -- stale/miss --> CL[API client adds<br/>Authorization: Bearer]
    CL --> NG[Nginx: TLS, headers,<br/>rate limit, route /api]
    NG --> MW1[CORS + request-id]
    MW1 --> MW2[JWT verify -> principal]
    MW2 --> MW3{RBAC: role/permission?}
    MW3 -- deny --> E403[403 RFC-7807]
    MW3 -- allow --> H[Route handler]
    H --> S[Service]
    S --> RP[Repository]
    RP --> DB[(PostgreSQL)]
    DB --> RP --> S --> H
    H --> AU[Audit middleware logs read if sensitive]
    AU --> JSON[Pydantic response model]
    JSON --> NG --> CL --> Q1 --> R
```

---

## 8. Data flow (evidence → insight)

```mermaid
flowchart LR
    UP[Upload] --> RAW[(Immutable evidence)]
    RAW --> H[Hash + custody]
    RAW -->|RO mount| AN[Analyzer adapter]
    AN --> TOOL[[TSK / Vol3 / TShark / YARA]]
    TOOL --> OUT[Raw tool output]
    OUT --> NORM[Normalizer -> Finding schema]
    NORM --> IOC[IOC extraction]
    NORM --> FIND[(Findings)]
    IOC --> INDS[(Indicators)]
    FIND --> ART[(Artifact files)]
    FIND --> RPT[Report engine]
    INDS --> RPT
    RPT --> DOC[PDF / HTML / JSON]
    FIND --> UIV[Dashboards / timelines]
    INDS --> UIV
```

**Normalization is the contract.** Every analyzer, regardless of tool, emits the
same `Finding`/`Indicator` shape (see `backend/app/schemas/finding.py`). This is
what lets dashboards, search, timelines, and reports be tool-agnostic — and what
makes adding Plaso/Sigma later a matter of writing one adapter.

---

## 9. Deployment topology

```mermaid
flowchart TB
    subgraph Host[Ubuntu 24.04 — VMware OVA]
        subgraph net_default[bridge network: default]
            NG[nginx :443]
            API[api]
            FE[frontend build]
        end
        subgraph net_internal[bridge network: internal — no egress]
            W[worker]
            BEAT[beat]
            PG[(postgres)]
            RDS[(redis)]
        end
        VOL1[(pgdata volume)]
        VOL2[(evidence volume)]
        VOL3[(artifacts volume)]
    end
    Internet((Analyst browser)) -->|HTTPS 443| NG
    NG --> API
    API --- PG
    API --- RDS
    W --- PG
    W --- RDS
    PG --- VOL1
    API -. RO .- VOL2
    W -. RO .- VOL2
    W --- VOL3
```

The **`internal` network has no route to the internet** — the worker (which runs
hostile samples) and the datastores cannot exfiltrate. Only Nginx is exposed.

See [DeploymentGuide.md](DeploymentGuide.md) for the concrete compose/OVA mapping
and [SecurityGuide.md](SecurityGuide.md) for the full isolation rationale.

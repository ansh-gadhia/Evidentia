# Developer Guide

How to set up, navigate, extend, and test Evidentia.

---

## 1. Prerequisites

| Tool | Version | Notes |
|---|---|---|
| Docker Engine | 24+ | with Compose v2 |
| Python | 3.12+ | for running backend/worker outside containers |
| Node.js | 20+ | frontend (repo tested with 20 LTS / 22) |
| Make | any | task runner |
| Git | 2.30+ | |

---

## 2. First run

```bash
git clone https://github.com/virtual-galaxy/evidentia.git && cd evidentia-dfir
make init                 # cp .env.example .env
$EDITOR .env              # set SECRET_KEY, POSTGRES_PASSWORD, REDIS_PASSWORD, admin
make up                   # build + start the stack
make migrate              # alembic upgrade head
make seed                 # roles + first superuser
pre-commit install        # enable git hooks
```

Open `http://localhost:8080`. API docs at `http://localhost:8080/api/v1/docs`.

### Hybrid dev (fast inner loop)

Run datastores in Docker, app processes on the host with hot reload:

```bash
docker compose up -d postgres redis
# Backend
cd backend && python3.12 -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
export $(grep -v '^#' ../.env | xargs)   # load env
alembic upgrade head
uvicorn app.main:app --reload            # :8000
# Frontend (new shell)
cd frontend && npm install && npm run dev # :5173, proxies /api -> :8000
```

---

## 3. Repository structure

```
evidentia-dfir/
├── frontend/                  # React SPA (TypeScript, Vite, Tailwind, shadcn/ui)
│   ├── src/
│   │   ├── api/               # Typed API client + TanStack Query hooks
│   │   ├── components/        # Design-system + feature components
│   │   │   └── ui/            # shadcn/ui primitives
│   │   ├── pages/             # Route-level views (dashboard, cases, modules)
│   │   ├── layouts/           # App shell, auth layout
│   │   ├── hooks/             # Reusable hooks
│   │   ├── lib/               # utils, axios instance, auth store
│   │   ├── types/             # Shared TS types (mirrors API schemas)
│   │   ├── App.tsx            # Router + providers
│   │   └── main.tsx           # Entry point
│   ├── index.html
│   └── *.config.*             # vite, tailwind, tsconfig, eslint, prettier
│
├── backend/                   # FastAPI application
│   ├── app/
│   │   ├── main.py            # App factory, middleware, router mount
│   │   ├── core/              # config, security, database, logging, exceptions
│   │   ├── models/            # SQLAlchemy ORM models (one file per aggregate)
│   │   ├── schemas/           # Pydantic request/response models
│   │   ├── api/
│   │   │   ├── deps.py        # DI: db session, current user, RBAC guards
│   │   │   └── v1/
│   │   │       ├── router.py  # Aggregates all v1 routers
│   │   │       └── endpoints/ # One module per resource group
│   │   ├── services/          # Business logic (hashing, storage, audit, custody, jobs)
│   │   └── crud/              # Repository layer (all DB access)
│   ├── alembic/               # Migrations (env.py, versions/)
│   ├── tests/                 # Pytest suite (unit + API)
│   └── pyproject.toml
│
├── worker/                    # Celery workers — where forensic tools run
│   ├── celery_app.py          # Celery instance + config
│   ├── results.py             # job state transitions + finding persistence
│   ├── tasks/                 # Thin Celery tasks (hashing, modules, report)
│   │   └── _runner.py         # generic run_analysis(job, AnalyzerClass)
│   ├── analyzers/             # Tool adapters behind BaseAnalyzer contract
│   │   ├── base.py            # Sandboxed argv execution, timeouts, parsing hooks
│   │   ├── tshark_analyzer.py
│   │   ├── volatility_analyzer.py
│   │   ├── tsk_analyzer.py
│   │   └── yara_analyzer.py
│   ├── reporting/             # Report renderer (Jinja2 → HTML/PDF/JSON) + templates
│   ├── yara_rules/builtin/    # Bundled built-in YARA rulesets
│   ├── tests/
│   └── pyproject.toml
│
├── docker/                    # Service images & configs
│   ├── nginx/                 # dev + prod reverse-proxy configs
│   └── forensic-tools/        # Base image: TSK, Volatility 3, TShark, YARA
│
├── infrastructure/            # OVA build + ops
│   ├── ova/                   # Packer template, cloud-init, build docs
│   └── systemd/               # Unit files for the appliance
│
├── scripts/                   # bootstrap.sh, seed_db.py, maintenance
├── docs/                      # MkDocs site (this documentation)
├── tests/                     # Cross-cutting / e2e tests
├── docker-compose.yml         # Dev stack
├── docker-compose.prod.yml    # Prod overrides
└── Makefile                   # Task runner
```

### Why a monorepo?

- **Atomic cross-cutting changes.** An API schema change and its frontend type +
  worker consumer land in one PR/commit, keeping the contract coherent.
- **Single CI surface** with per-path filters (a frontend-only change skips Python).
- **Shared docs and infra** sit next to the code they describe.

---

## 4. Coding standards (summary)

See [CONTRIBUTING.md](../CONTRIBUTING.md) for the enforced rules. In short:

- **Backend:** type hints, Ruff + Black (line length 100), Pydantic at boundaries,
  logic in `services/`, DB access in `crud/`, never `shell=True`.
- **Frontend:** TS strict, ESLint + Prettier, functional components, typed API client.
- **Tests required** for new behavior; `make lint typecheck test` must pass.

---

## 5. Database migrations

```bash
# After changing a model:
make makemigration m="add quarantine status to evidence"
# Review the generated file in backend/alembic/versions/, then:
make migrate
```

Never hand-edit applied migrations; create a new one. Migrations are reviewed in PRs.

---

## 6. Adding a new analysis module (the extension pattern)

This is the most common extension. Example: adding **Plaso** timeline analysis.

1. **Adapter** — create `worker/analyzers/plaso_analyzer.py` subclassing
   `BaseAnalyzer`. Implement `build_argv(params)` and `parse(output) -> list[Finding]`.
   Tool execution, timeouts, and sandboxing are inherited — never call `subprocess`
   directly.
2. **Task** — add `worker/tasks/timeline.py` registering a Celery task that loads
   evidence, runs the adapter, and persists findings via the shared result writer.
3. **Schema** — add a `params` model in `backend/app/schemas/job.py` and register
   the `module`/`analyzer` enum values.
4. **API** — no new endpoint usually needed; `POST /jobs` dispatches by `module`.
5. **Frontend** — add a module page under `src/pages/`, a typed hook, and a result
   view that reads the normalized findings.
6. **Tests** — adapter unit test with a captured-output fixture (no real tool),
   plus an API test for param validation.
7. **Docs** — document params in [API.md](API.md) and update the roadmap.

Because all analyzers emit the same normalized `Finding`/`Indicator` shape,
dashboards, search, and reports work with zero changes.

---

## 7. Generating the frontend API client

```bash
# With the API running:
cd frontend
npm run gen:api          # reads /api/v1/openapi.json -> src/api/generated/
```

This keeps the frontend types in lockstep with the backend contract. The generated
client is wrapped by hand-written hooks in `src/api/` (so call sites stay stable).

---

## 8. Testing

```bash
make test                          # full suite
docker compose exec api pytest -q tests/api/test_evidence.py   # focused
cd frontend && npm run test        # Vitest watch
cd frontend && npm run test -- --run --coverage
```

- Backend tests use a transactional fixture (`conftest.py`) that rolls back per test.
- No test may touch the network or require real evidence; use fixtures under
  `tests/fixtures/`.
- Worker analyzer tests assert on parsing logic using captured tool output, so they
  run without the forensic binaries installed.

---

## 9. Debugging tips

- `make logs` tails everything; `docker compose logs -f worker` for one service.
- Celery tasks: enable `--profile observability` and open Flower at `:5555`.
- API request correlation: grep logs by the `X-Request-ID` from a failing response.
- DB shell: `docker compose exec postgres psql -U evidentia evidentia`.

# Evidentia Backend (FastAPI)

The REST API: authentication, RBAC, cases, evidence ingest, job orchestration,
findings, and reports. It owns all relational state and dispatches forensic work
to the worker over Redis — it never executes forensic tools itself.

## Layout

```
app/
├── main.py        # app factory, middleware, router mount
├── core/          # config, security, database, logging, exceptions
├── models/        # SQLAlchemy models (the ERD)
├── schemas/       # Pydantic request/response models
├── api/v1/        # routers + endpoints (one module per resource)
├── services/      # business logic (hashing, storage, audit, custody, jobs)
alembic/           # migrations
tests/             # pytest suite
```

## Run

```bash
python3.12 -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
export $(grep -v '^#' ../.env | xargs)
alembic upgrade head
uvicorn app.main:app --reload
```

Docs at `http://localhost:8000/api/v1/docs`.

## Test & lint

```bash
pytest -q            # unit tests run without a DB; DB tests need Postgres
ruff check app && black --check app && mypy app
```

See [docs/DeveloperGuide.md](../docs/DeveloperGuide.md) and
[docs/API.md](../docs/API.md).

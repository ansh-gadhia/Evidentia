# scripts/

Repository-level operational scripts (run from the host).

| Script | Purpose |
|---|---|
| `bootstrap.sh` | One-shot local bring-up: up → wait healthy → migrate → seed |
| `backup.sh` | `pg_dump` the database to `./backups/` (wire to a cron/systemd timer) |

> Application-level tooling that needs the app context (e.g. DB seeding) lives in
> `backend/app/scripts/` so it is importable inside the API container
> (`python -m app.scripts.seed_db`).

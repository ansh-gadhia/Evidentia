# Deployment Guide

Covers the development stack, the configuration/environment strategy, the
production stack on Ubuntu 24.04, and building the VMware OVA appliance.

---

## 1. Environment strategy

Configuration is **12-factor**: all settings come from environment variables,
loaded from `.env` in dev and from the host environment / secrets in prod.

| Environment | `CYBERFORENSICS_ENV` | Source of config | Code mounting |
|---|---|---|---|
| Development | `development` | `.env` file | bind-mount + reload |
| Staging | `staging` | host env / CI secrets | image-baked |
| Production / OVA | `production` | cloud-init-generated `.env` + secrets | image-baked |

Settings are centralized in `backend/app/core/config.py` (Pydantic `BaseSettings`).
Precedence: real environment variables > `.env` > defaults. The same image runs in
every environment; only configuration changes.

**Never** ship the `.env.example` defaults to production — they are placeholders.

---

## 2. Development deployment (Docker Compose)

```bash
make init        # cp .env.example .env  (then edit secrets)
make up          # docker compose up -d --build
make migrate     # alembic upgrade head
make seed        # roles + first superuser
```

Service map (dev):

| Service | Purpose | Exposed |
|---|---|---|
| `nginx` | Edge: serves SPA, proxies `/api` | `8080` |
| `frontend` | One-shot build into a shared volume | — |
| `api` | FastAPI (uvicorn `--reload`) | internal |
| `worker` | Celery worker + forensic tools | internal |
| `beat` | Celery scheduled tasks | internal |
| `postgres` | Database | internal |
| `redis` | Broker + result backend | internal |
| `flower` | Celery monitoring (`--profile observability`) | `5555` |

Bring-up order is enforced by healthchecks: `postgres`/`redis` healthy → `api`
healthy → `worker`/`nginx` start. Verify with `make ps` and `make logs`.

---

## 3. Production deployment (Ubuntu 24.04)

Production layers `docker-compose.prod.yml` over the base file:

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
# or
make prod-up
```

Differences in prod:

- **No source bind-mounts**; code is baked into images.
- API served by **Gunicorn + Uvicorn workers** (`API_WORKERS`).
- **TLS** on `443`; HTTP `80` redirects. Certs in `infrastructure/tls/`.
- **Resource limits** and `restart: always`.
- Worker, beat, postgres, redis on the **`internal` (no-egress) network**.
- `read_only` root filesystem for the API with `tmpfs` scratch.

### TLS

Place `fullchain.pem` and `privkey.pem` in `infrastructure/tls/`. For the OVA,
cloud-init generates a self-signed cert on first boot; operators replace it with a
CA-signed cert (instructions in the appliance MOTD).

### Backups

- **Database:** `pg_dump` on a cron/systemd timer to an off-appliance target.
- **Evidence & custody:** the evidence volume is the system of record; back it up
  with file-level snapshots. The custody ledger lives in Postgres (backed up with
  the DB).

---

## 4. Building the VMware OVA appliance

The OVA is built with **HashiCorp Packer** from an Ubuntu 24.04 cloud image; the
application is provisioned via **cloud-init** and managed by **systemd**.

```bash
cd infrastructure/ova
packer init evidentia.pkr.hcl
packer build evidentia.pkr.hcl        # outputs output/evidentia-<version>.ova
# or from repo root:
make ova
```

### What the build does

1. Boots Ubuntu 24.04, applies updates, installs Docker Engine + Compose plugin.
2. Copies the repo to `/opt/evidentia` and pre-pulls/builds images.
3. Installs the systemd unit `evidentia.service` (see `infrastructure/systemd/`) which
   runs the production compose stack on boot.
4. Installs a **first-boot** cloud-init script that:
   - Generates strong secrets and writes `/opt/evidentia/.env` (no shipped defaults).
   - Generates a self-signed TLS cert.
   - Runs migrations and seeds the first admin (printing a one-time password to
     the console / MOTD).
5. Hardens the host: unattended-security-upgrades, UFW (allow 443 only), disables
   password SSH (key-only), enables AppArmor.

### First boot (operator)

1. Import the OVA into VMware (Workstation/ESXi/vSphere). Recommended: 4 vCPU,
   16 GB RAM, 200+ GB disk for evidence.
2. Power on; note the IP and one-time admin password from the console.
3. Browse to `https://<appliance-ip>/`, log in, **change the password**, replace
   the TLS cert, and create analyst accounts.

See [`infrastructure/ova/README.md`](../infrastructure/ova/README.md) for the full
appliance build/runbook and [SecurityGuide.md](SecurityGuide.md) for the isolation
posture.

---

## 5. Operations

| Task | Command |
|---|---|
| Status | `make ps` |
| Logs | `make logs` / `docker compose logs -f <svc>` |
| Migrate | `make migrate` |
| Restart a service | `docker compose restart api` |
| Scale workers | `docker compose up -d --scale worker=4` |
| DB shell | `docker compose exec postgres psql -U evidentia evidentia` |
| Update | `git pull && docker compose -f ... up -d --build && make migrate` |

### Health & monitoring
- `GET /api/v1/health/live` — process up.
- `GET /api/v1/health/ready` — DB + broker reachable.
- Flower (`:5555`) for queue depth and task state.
- Structured JSON logs are shipped to the host journal; forward to a SIEM as needed.

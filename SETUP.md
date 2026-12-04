# Evidentia — Setup Instructions

Step-by-step bring-up on a **fresh Ubuntu 24.04 LTS server** (the target dev/host
environment). Two paths are covered:

- **A. Docker (recommended)** — the whole stack in containers.
- **B. Hybrid dev** — datastores in Docker, app processes on the host with hot reload.

Plus **C. Building the VMware OVA appliance**.

> The repository ships **without** a `git` history, `.env`, or installed
> dependencies — this is intentional. Nothing was built or run when these files
> were generated; you provision everything below on your server.

---

## 0. Prerequisites (install once on the server)

```bash
# System packages
sudo apt-get update
sudo apt-get install -y git make curl ca-certificates gnupg

# Docker Engine + Compose plugin (official repo)
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo tee /etc/apt/keyrings/docker.asc >/dev/null
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] \
  https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo $VERSION_CODENAME) stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list >/dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

# Run docker without sudo (log out/in afterwards)
sudo usermod -aG docker "$USER"
```

Verify:

```bash
docker --version && docker compose version
```

For **path B** also install: Python 3.12+ (`sudo apt-get install -y python3.12 python3.12-venv`)
and Node.js 20+/22 (e.g. via `nvm` or NodeSource).

---

## A. Docker bring-up (recommended)

```bash
# 1. Get the code onto the server (copy this directory, or once it's a git repo:)
cd /opt && git clone <your-repo-url> evidentia && cd evidentia
#   (If you generated these files locally, just `cd` into the project directory.)

# 2. Initialize git (the repo ships without history)
git init && git add -A && git commit -m "chore: initial Evidentia scaffold"

# 3. Create your environment file and set REAL secrets
make init                     # copies .env.example -> .env
openssl rand -hex 32          # generate values for SECRET_KEY, DB & Redis passwords
$EDITOR .env                  # set SECRET_KEY, POSTGRES_PASSWORD, REDIS_PASSWORD,
                              # CELERY_BROKER_URL / CELERY_RESULT_BACKEND (match the
                              # Redis password), and FIRST_SUPERUSER_* admin creds.

# 4. Build + start everything, wait for health, migrate, seed — one command:
./scripts/bootstrap.sh
#   (equivalently: make up && make migrate && make seed)
```

Open:

- **UI:** http://SERVER_IP:8080
- **API docs (Swagger):** http://SERVER_IP:8080/api/v1/docs

Log in with the `FIRST_SUPERUSER_EMAIL` / `FIRST_SUPERUSER_PASSWORD` from your `.env`.

Useful commands:

```bash
make ps        # container status
make logs      # tail all logs
make down      # stop the stack
make help      # all targets
```

### First end-to-end test

1. Create a case in the UI (or `POST /api/v1/cases`).
2. Initialize evidence, upload a small PCAP, and call `complete` — the worker
   hashes it and the status flips to `ready` with MD5/SHA1/SHA256 populated.
3. `POST /api/v1/jobs` with `module: "network"` → poll `GET /jobs/{id}` →
   view findings under the case.

---

## B. Hybrid dev (fast inner loop)

```bash
# Datastores only, in Docker
docker compose up -d postgres redis

# Backend (terminal 1)
cd backend
python3.12 -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
set -a; source ../.env; set +a          # load env (POSTGRES_HOST=localhost, REDIS_HOST=localhost)
alembic upgrade head
python -m app.scripts.seed_db
uvicorn app.main:app --reload            # http://localhost:8000

# Worker (terminal 2) — needs the forensic tools installed locally,
# or run it in Docker: `docker compose up -d worker`
cd worker
source ../backend/.venv/bin/activate
pip install -e .
celery -A celery_app.celery worker --loglevel=info

# Frontend (terminal 3)
cd frontend
npm install
npm run dev                              # http://localhost:5173 (proxies /api -> :8000)
```

> When running backend/worker on the host, set `POSTGRES_HOST=localhost` and
> `REDIS_HOST=localhost` in your shell (the `.env` defaults target the compose
> service names `postgres`/`redis`).

---

## C. Build the VMware OVA appliance

Requires [Packer](https://developer.hashicorp.com/packer/install) 1.10+ and a
VMware builder. See `infrastructure/ova/README.md` for full detail.

```bash
cd infrastructure/ova
packer init evidentia.pkr.hcl
packer build evidentia.pkr.hcl        # -> output/evidentia-<version>.ova
# or: make ova
```

Import the OVA into VMware (4 vCPU / 16 GB RAM / 200+ GB disk recommended), power
on, and read the console for the appliance URL and one-time admin password. The
first boot auto-generates secrets, TLS, runs migrations, and seeds the admin.

---

## Production stack (existing Ubuntu host, no OVA)

```bash
make prod-up            # docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
make migrate
make seed
```

Place TLS certs in `infrastructure/tls/` (`fullchain.pem`, `privkey.pem`). The
edge listens on `443` and redirects `80`. See `docs/DeploymentGuide.md`.

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| `permission denied` on docker | Re-login after `usermod -aG docker`, or use `sudo` |
| API unhealthy | `make logs` → check `api`; ensure DB/Redis healthy and `.env` secrets set |
| Redis auth errors | Ensure `CELERY_BROKER_URL`/`RESULT_BACKEND` use the same password as `REDIS_PASSWORD` |
| `alembic` no tables | Run `make migrate` (and `make seed`) after the API is healthy |
| Frontend can't reach API | In dev, Vite proxies `/api`→`:8000`; in compose, Nginx proxies on `:8080` |
| Port 8080 in use | Change the `nginx` port mapping in `docker-compose.yml` |

More detail: `docs/DeveloperGuide.md`, `docs/DeploymentGuide.md`, `docs/SecurityGuide.md`.

#!/usr/bin/env bash
# ════════════════════════════════════════════════════════════════════════════
# Evidentia — one-shot local bring-up.
#   ./scripts/bootstrap.sh
# Brings the dev stack up, waits for health, migrates, and seeds.
# ════════════════════════════════════════════════════════════════════════════
set -euo pipefail
cd "$(dirname "$0")/.."

echo "==> [1/5] Ensuring .env exists"
if [[ ! -f .env ]]; then
  cp .env.example .env
  echo "    Created .env from template. EDIT SECRETS before using in production."
fi

echo "==> [2/5] Building & starting the stack"
docker compose up -d --build

echo "==> [3/5] Waiting for the API to become healthy"
for i in $(seq 1 30); do
  if docker compose exec -T api python -c \
      "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://localhost:8000/api/v1/health/live').status==200 else 1)" \
      >/dev/null 2>&1; then
    echo "    API is healthy."
    break
  fi
  sleep 3
  [[ "$i" == "30" ]] && { echo "    API did not become healthy in time."; docker compose logs api; exit 1; }
done

echo "==> [4/5] Applying database migrations"
docker compose exec -T api alembic upgrade head

echo "==> [5/5] Seeding roles + first superuser"
docker compose exec -T api python -m app.scripts.seed_db

cat <<'EOF'

✔ Evidentia is up.
    UI:        http://localhost:8080
    API docs:  http://localhost:8080/api/v1/docs
    Login with FIRST_SUPERUSER_EMAIL / FIRST_SUPERUSER_PASSWORD from your .env.

Stop with:  make down
Logs with:  make logs
EOF

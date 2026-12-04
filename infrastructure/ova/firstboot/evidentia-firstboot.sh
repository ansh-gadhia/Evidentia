#!/usr/bin/env bash
# Runs exactly once on the appliance's first boot (via evidentia-firstboot.service).
# Generates secrets, TLS, brings up the stack, seeds the admin, then self-disables.
set -euo pipefail
cd /opt/evidentia

SENTINEL=/opt/evidentia/.firstboot-done
[[ -f "$SENTINEL" ]] && { echo "First-boot already completed."; exit 0; }

gen() { openssl rand -hex 32; }

echo "==> Generating secrets and .env"
ADMIN_PW="$(openssl rand -base64 18)"
cp .env.example .env
sed -i "s|^CYBERFORENSICS_ENV=.*|CYBERFORENSICS_ENV=production|" .env
sed -i "s|^SECRET_KEY=.*|SECRET_KEY=$(gen)|" .env
sed -i "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(gen)|" .env
REDIS_PW="$(gen)"
sed -i "s|^REDIS_PASSWORD=.*|REDIS_PASSWORD=${REDIS_PW}|" .env
sed -i "s|^CELERY_BROKER_URL=.*|CELERY_BROKER_URL=redis://:${REDIS_PW}@redis:6379/0|" .env
sed -i "s|^CELERY_RESULT_BACKEND=.*|CELERY_RESULT_BACKEND=redis://:${REDIS_PW}@redis:6379/1|" .env
sed -i "s|^FIRST_SUPERUSER_PASSWORD=.*|FIRST_SUPERUSER_PASSWORD=${ADMIN_PW}|" .env

echo "==> Generating self-signed TLS certificate"
mkdir -p infrastructure/tls
openssl req -x509 -newkey rsa:4096 -nodes -days 825 \
  -keyout infrastructure/tls/privkey.pem \
  -out infrastructure/tls/fullchain.pem \
  -subj "/CN=evidentia.local"

echo "==> Starting production stack"
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build

echo "==> Waiting for API, then migrating and seeding"
sleep 20
docker compose exec -T api alembic upgrade head
docker compose exec -T api python -m app.scripts.seed_db

IP="$(hostname -I | awk '{print $1}')"
MOTD=/etc/motd
{
  echo "════════════════════════════════════════════════════════════"
  echo " Evidentia appliance is ready."
  echo "   URL:            https://${IP}/"
  echo "   Admin login:    admin@evidentia.local"
  echo "   One-time pass:  ${ADMIN_PW}"
  echo "   >> Change this password and replace the TLS cert immediately."
  echo "════════════════════════════════════════════════════════════"
} | tee "$MOTD"

touch "$SENTINEL"
systemctl disable evidentia-firstboot.service || true
echo "==> First-boot complete"

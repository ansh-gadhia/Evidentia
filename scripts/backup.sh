#!/usr/bin/env bash
# Back up the Evidentia database to ./backups/. Intended for a cron/systemd timer.
#   ./scripts/backup.sh [output_dir]
set -euo pipefail
cd "$(dirname "$0")/.."

OUT_DIR="${1:-./backups}"
mkdir -p "$OUT_DIR"
# Timestamp passed in so the script stays deterministic if invoked by automation.
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="$OUT_DIR/evidentia-db-$STAMP.sql.gz"

# shellcheck disable=SC1091
set -a; [[ -f .env ]] && source .env; set +a

echo "==> Dumping database to $FILE"
docker compose exec -T postgres pg_dump -U "${POSTGRES_USER:-evidentia}" "${POSTGRES_DB:-evidentia}" \
  | gzip > "$FILE"
echo "==> Done. Evidence volumes must be backed up separately (file-level snapshot)."

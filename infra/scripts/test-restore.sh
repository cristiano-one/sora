#!/usr/bin/env bash
# ==============================================================================
# Sora — Teste de restore (valida o backup sem tocar em produção)
# ==============================================================================
# Baixa o último dump do restic, restaura num PostgreSQL efêmero e valida
# contagens mínimas. Agenda sugerida (1º domingo do mês, servidor):
#
#   5 4 1-7 * *  [ "$(date +\%u)" = 7 ] && /opt/sora/infra/scripts/test-restore.sh \
#                   >> /var/log/sora-test-restore.log 2>&1
#
# O guard %u = 7 fica no COMANDO (não nos campos do cron): dia-do-mês e
# dia-da-semana restritos ao mesmo tempo são OR, não AND no cron.
#
# Uso:
#   sudo -i ./infra/scripts/test-restore.sh
# ==============================================================================

set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=common.sh
source "$SCRIPT_DIR/common.sh"

RESTIC_ENV_FILE="${RESTIC_ENV_FILE:-/root/.restic-env}"
CONTAINER="sora-restore-test"
HOSTNAME_TAG="$(hostname -s 2>/dev/null || echo 'sora-server')"

require_root

[ -f "$RESTIC_ENV_FILE" ] || die "arquivo $RESTIC_ENV_FILE não encontrado (veja infra/scripts/restic-env.example)."
# shellcheck source=/dev/null
source "$RESTIC_ENV_FILE"
[ -n "${RESTIC_REPOSITORY:-}" ] || die "RESTIC_REPOSITORY não definido em $RESTIC_ENV_FILE."

WEBHOOK_ALERT_URL="${BACKUP_WEBHOOK_ALERT_URL:-$(env_get BACKUP_WEBHOOK_ALERT_URL)}"

WORK_DIR="$(mktemp -d)"
cleanup() {
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

notify() {
  log "$1"
  if [ -n "$WEBHOOK_ALERT_URL" ] && command -v curl >/dev/null 2>&1; then
    curl -fsSL -X POST -H "Content-Type: application/json" \
      -d "{\"content\":\"$1\"}" "$WEBHOOK_ALERT_URL" >/dev/null 2>&1 || true
  fi
}

fail() {
  notify "❌ TESTE DE RESTORE FALHOU ($HOSTNAME_TAG): $1"
  exit 1
}

log "== 1/4 Localizando o último dump no restic =="
DUMP_PATH="$(restic ls latest --tag "$HOSTNAME_TAG" 2>/dev/null \
  | grep -E '/backups/postgres/sora-[0-9]{8}-[0-9]{6}\.dump$' | head -n1)"
[ -n "$DUMP_PATH" ] || fail "dump não encontrado no último snapshot de $HOSTNAME_TAG."

log "== 2/4 Baixando $DUMP_PATH =="
restic dump latest --tag "$HOSTNAME_TAG" "$DUMP_PATH" > "$WORK_DIR/sora.dump" \
  || fail "restic dump"
[ -s "$WORK_DIR/sora.dump" ] || fail "dump vazio."

log "== 3/4 Restaurando em PostgreSQL efêmero =="
docker run -d --name "$CONTAINER" -e POSTGRES_PASSWORD=test postgres:16-alpine >/dev/null
for _ in $(seq 1 30); do
  docker exec "$CONTAINER" pg_isready -U postgres >/dev/null 2>&1 && break
  sleep 2
done
docker exec "$CONTAINER" pg_isready -U postgres >/dev/null || fail "PG efêmero não subiu."

docker exec "$CONTAINER" createdb -U postgres sora
docker exec -i "$CONTAINER" pg_restore -U postgres -d sora --no-owner \
  < "$WORK_DIR/sora.dump" || fail "pg_restore retornou erro"

log "== 4/4 Validando contagens =="
TENANTS="$(docker exec "$CONTAINER" psql -U postgres -d sora -tAc "SELECT count(*) FROM tenants;" | tr -dc '0-9')"
USERS="$(docker exec "$CONTAINER" psql -U postgres -d sora -tAc "SELECT count(*) FROM users;" | tr -dc '0-9')"
CLIENTS="$(docker exec "$CONTAINER" psql -U postgres -d sora -tAc "SELECT count(*) FROM clients;" | tr -dc '0-9')"

[ "${TENANTS:-0}" -gt 0 ] || fail "tenants vazio ($TENANTS)"
[ "${USERS:-0}" -gt 0 ] || fail "users vazio ($USERS)"

notify "✅ Teste de restore OK ($HOSTNAME_TAG): $TENANTS tenants, $USERS users, ${CLIENTS:-0} clients."

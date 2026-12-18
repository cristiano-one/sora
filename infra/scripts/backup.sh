#!/usr/bin/env bash
# ==============================================================================
# Sora — Backup completo (base + storage + configs) com offsite criptografado
# ==============================================================================
# 1. pg_dump validado da base (via backup-postgres.sh, retenção local 7d).
# 2. Snapshot do bucket de storage (prontuários/anexos) via rclone sync.
# 3. Snapshot restic (criptografado + deduplicado) de dump + storage + configs
#    (incluindo o .env, necessário para o ENCRYPTION_KEY das colunas cifradas).
# 4. Retenção (7 diários / 4 semanais / 6 mensais) e `restic check` aos domingos.
#
# Uso:
#   sudo -i ./infra/scripts/backup.sh
#
# Pré-requisitos:
#   - restic e rclone instalados (o bootstrap-server.sh instala).
#   - /root/.restic-env (chmod 600) com RESTIC_REPOSITORY, RESTIC_PASSWORD e
#     credenciais S3 do bucket de backup (veja infra/scripts/restic-env.example).
#
# Variáveis (opcionais, lidas do .env ou sobrescritas via ambiente):
#   RESTIC_ENV_FILE          (padrão: /root/.restic-env)
#   RETENTION_DAYS           (padrão: 7) — retenção local dos dumps
#   BACKUP_HEALTHCHECK_URL   URL do healthchecks.io (ping start/fail/success)
#   BACKUP_WEBHOOK_ALERT_URL Webhook (Slack/Discord/HTTP) para alerta de falha
# ==============================================================================

set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=common.sh
source "$SCRIPT_DIR/common.sh"

RESTIC_ENV_FILE="${RESTIC_ENV_FILE:-/root/.restic-env}"

require_root

[ -f "$RESTIC_ENV_FILE" ] || die "arquivo $RESTIC_ENV_FILE não encontrado (veja infra/scripts/restic-env.example)."
# shellcheck source=/dev/null
source "$RESTIC_ENV_FILE"
[ -n "${RESTIC_REPOSITORY:-}" ] || die "RESTIC_REPOSITORY não definido em $RESTIC_ENV_FILE."
[ -n "${RESTIC_PASSWORD:-}" ] || die "RESTIC_PASSWORD não definido em $RESTIC_ENV_FILE."

require_env_file
cd "$SORA_ROOT"

BACKUP_DIR="${BACKUP_DIR:-$SORA_ROOT/backups}"
DUMP_DIR="$BACKUP_DIR/postgres"
STORAGE_SNAPSHOT_DIR="$BACKUP_DIR/storage-snapshot"
HOSTNAME_TAG="$(hostname -s 2>/dev/null || echo 'sora-server')"

HEALTHCHECKS_URL="${BACKUP_HEALTHCHECK_URL:-$(env_get BACKUP_HEALTHCHECK_URL)}"
WEBHOOK_ALERT_URL="${BACKUP_WEBHOOK_ALERT_URL:-$(env_get BACKUP_WEBHOOK_ALERT_URL)}"

healthcheck() {
  local status="$1" msg="${2:-}"
  [ -n "$HEALTHCHECKS_URL" ] || return 0
  command -v curl >/dev/null 2>&1 || return 0
  case "$status" in
    start)   curl -fsSL -m 10 --retry 2 "$HEALTHCHECKS_URL/start" -o /dev/null 2>/dev/null || true ;;
    success) curl -fsSL -m 10 --retry 2 "$HEALTHCHECKS_URL" -o /dev/null 2>/dev/null || true ;;
    fail)    curl -fsSL -m 10 --retry 2 "$HEALTHCHECKS_URL/fail" -d "$msg" -o /dev/null 2>/dev/null || true ;;
  esac
}

notify_failure() {
  local exit_code="$?"
  if [ -n "$WEBHOOK_ALERT_URL" ] && command -v curl >/dev/null 2>&1; then
    curl -fsSL -X POST -H "Content-Type: application/json" \
      -d "{\"content\":\"❌ [Sora Backup] Falha (exit ${exit_code}) em ${HOSTNAME_TAG}.\"}" \
      "$WEBHOOK_ALERT_URL" >/dev/null 2>&1 || true
  fi
  healthcheck fail "exit ${exit_code}"
  exit "$exit_code"
}
trap notify_failure ERR

healthcheck start

log "== 1/4 Dump do PostgreSQL =="
"$SCRIPT_DIR/backup-postgres.sh"

log "== 2/4 Snapshot do storage (S3/MinIO) =="
STORAGE_PROVIDER="$(env_get STORAGE_PROVIDER)"
STORAGE_BUCKET="$(env_get STORAGE_BUCKET)"
if [ "$STORAGE_PROVIDER" = "s3" ] && [ -n "$STORAGE_BUCKET" ]; then
  command -v rclone >/dev/null 2>&1 || die "rclone não instalado (necessário para o backup do storage)."

  export RCLONE_CONFIG_SRC_TYPE=s3
  SRC_ACCESS_KEY="$(env_get STORAGE_ACCESS_KEY_ID)"
  SRC_SECRET_KEY="$(env_get STORAGE_SECRET_ACCESS_KEY)"
  SRC_ENDPOINT="$(env_get STORAGE_ENDPOINT)"
  SRC_REGION="$(env_get STORAGE_REGION)"
  [ -n "$SRC_ACCESS_KEY" ] && export RCLONE_CONFIG_SRC_ACCESS_KEY_ID="$SRC_ACCESS_KEY"
  [ -n "$SRC_SECRET_KEY" ] && export RCLONE_CONFIG_SRC_SECRET_ACCESS_KEY="$SRC_SECRET_KEY"
  [ -n "$SRC_ENDPOINT" ] && export RCLONE_CONFIG_SRC_ENDPOINT="$SRC_ENDPOINT"
  [ -n "$SRC_REGION" ] && export RCLONE_CONFIG_SRC_REGION="$SRC_REGION"

  install -d -m 700 "$STORAGE_SNAPSHOT_DIR"
  rclone sync "src:${STORAGE_BUCKET}" "$STORAGE_SNAPSHOT_DIR/" \
    --transfers 8 --checkers 16
  log "storage sincronizado: $(du -sh "$STORAGE_SNAPSHOT_DIR" | cut -f1)"
else
  log "AVISO: storage não configurado (STORAGE_PROVIDER != s3 ou STORAGE_BUCKET vazio) — apenas a base será copiada."
fi

log "== 3/4 Snapshot restic (dump + storage + configs) =="
RESTIC_TARGETS=()
for p in "$DUMP_DIR" "$STORAGE_SNAPSHOT_DIR" "$SORA_ENV_FILE" "$SORA_ROOT/infra/compose" "$SORA_ROOT/infra/postgres/init"; do
  [ -e "$p" ] && RESTIC_TARGETS+=("$p")
done
[ "${#RESTIC_TARGETS[@]}" -gt 0 ] || die "nenhum alvo de backup encontrado."
restic backup --tag "$HOSTNAME_TAG" "${RESTIC_TARGETS[@]}"

log "== 4/4 Retenção e verificação =="
restic forget --tag "$HOSTNAME_TAG" --keep-daily 7 --keep-weekly 4 --keep-monthly 6 --prune
if [ "$(date +%u)" -eq 7 ]; then
  restic check
fi

healthcheck success
log "Backup concluído com sucesso."

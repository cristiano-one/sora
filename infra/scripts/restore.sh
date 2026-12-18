#!/usr/bin/env bash
# ==============================================================================
# Sora — Restore completo (base + storage) a partir do restic
# ==============================================================================
# ATENÇÃO: substitui os dados atuais da base e do storage.
#
# Uso:
#   sudo -i ./infra/scripts/restore.sh            # último snapshot deste host
#   sudo -i ./infra/scripts/restore.sh <snapshot> # snapshot específico
#   sudo -i ./infra/scripts/restore.sh latest --yes  # sem confirmação
#
# Antes de dropar a base, faz um dump de segurança do estado atual em
# backups/pre-restore/. Pode ser dispensado com --no-safety-dump.
# ==============================================================================

set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=common.sh
source "$SCRIPT_DIR/common.sh"

RESTIC_ENV_FILE="${RESTIC_ENV_FILE:-/root/.restic-env}"
SNAPSHOT="latest"
ASSUME_YES=0
SAFETY_DUMP=1

for a in "$@"; do
  case "$a" in
    --yes|-y) ASSUME_YES=1 ;;
    --no-safety-dump) SAFETY_DUMP=0 ;;
    -*) die "opção desconhecida: $a (use --help ou veja o cabeçalho do script)" ;;
    *) SNAPSHOT="$a" ;;
  esac
done

require_root

[ -f "$RESTIC_ENV_FILE" ] || die "arquivo $RESTIC_ENV_FILE não encontrado (veja infra/scripts/restic-env.example)."
# shellcheck source=/dev/null
source "$RESTIC_ENV_FILE"
[ -n "${RESTIC_REPOSITORY:-}" ] || die "RESTIC_REPOSITORY não definido em $RESTIC_ENV_FILE."
[ -n "${RESTIC_PASSWORD:-}" ] || die "RESTIC_PASSWORD não definido em $RESTIC_ENV_FILE."

require_env_file
cd "$SORA_ROOT"

HOSTNAME_TAG="$(hostname -s 2>/dev/null || echo 'sora-server')"
BACKUP_DIR="${BACKUP_DIR:-$SORA_ROOT/backups}"

DB_NAME="$(env_get POSTGRES_DB)"
DB_USER="$(env_get POSTGRES_USER)"
case "$DB_NAME" in
  ''|*[!A-Za-z0-9_]*) die "POSTGRES_DB inválido no .env: '$DB_NAME'" ;;
esac
case "$DB_USER" in
  ''|*[!A-Za-z0-9_]*) die "POSTGRES_USER inválido no .env: '$DB_USER'" ;;
esac

RESTORE_DIR="$(mktemp -d "$BACKUP_DIR/restore.XXXXXX")"
chmod 700 "$RESTORE_DIR"
SAFETY=""

on_exit() {
  local rc=$?
  rm -rf "$RESTORE_DIR"
  if [ "$rc" -ne 0 ]; then
    cat >&2 <<EOF

*** RESTAURAÇÃO INTERROMPIDA (exit $rc) — os serviços de aplicação podem estar parados. ***
Recupere, em ordem de preferência:
  restaurar o estado anterior : $0 latest --yes
  dump de segurança          : ${SAFETY:-<arquivo em $BACKUP_DIR/pre-restore/>}
  subir os serviços           : docker compose -f infra/compose/docker-compose.prod.yml up -d
EOF
  fi
  exit "$rc"
}
trap on_exit EXIT

log "Snapshots deste host ($HOSTNAME_TAG):"
restic snapshots --tag "$HOSTNAME_TAG" --latest 5 || true

SNAP_FILTER=()
[ "$SNAPSHOT" = "latest" ] && SNAP_FILTER=(--tag "$HOSTNAME_TAG")

if [ "$ASSUME_YES" -ne 1 ]; then
  printf 'Isso substituirá TODOS os dados (base + storage). Digite "RESTAURAR" para continuar: ' >&2
  read -r answer
  [ "$answer" = "RESTAURAR" ] || die "operação cancelada."
fi

log "== 1/6 Restaurando snapshot $SNAPSHOT =="
restic restore "$SNAPSHOT" "${SNAP_FILTER[@]}" --target "$RESTORE_DIR"

DUMP_FILE="$(find "$RESTORE_DIR" -type f -name 'sora-*.dump' -printf '%T@ %p\n' 2>/dev/null | sort -rn | head -n1 | cut -d' ' -f2-)"
[ -n "$DUMP_FILE" ] || die "dump não encontrado no snapshot $SNAPSHOT."
STORAGE_SRC="$(find "$RESTORE_DIR" -type d -name 'storage-snapshot' 2>/dev/null | head -n1)"

log "== 2/6 Dump de segurança do estado atual =="
if [ "$SAFETY_DUMP" -eq 1 ]; then
  SAFETY_DIR="$BACKUP_DIR/pre-restore"
  install -d -m 700 "$SAFETY_DIR"
  SAFETY="$SAFETY_DIR/sora-$(date +%Y%m%d-%H%M%S).dump"
  if compose exec -T postgres sh -c 'exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$SAFETY.tmp"; then
    mv "$SAFETY.tmp" "$SAFETY"
    chmod 600 "$SAFETY"
    log "   estado anterior salvo em $SAFETY"
  else
    rm -f "$SAFETY.tmp"
    log "AVISO: dump de segurança falhou — continuando."
  fi
else
  log "   pulado (--no-safety-dump)."
fi

log "== 3/6 Parando serviços de aplicação (postgres/redis continuam) =="
compose stop api web worker scheduler >/dev/null 2>&1 || true

log "== 4/6 Recriando e restaurando a base =="
compose exec -T postgres psql -U "$DB_USER" -d postgres -v ON_ERROR_STOP=1 \
  -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${DB_NAME}' AND pid <> pg_backend_pid();" \
  -c "DROP DATABASE IF EXISTS \"${DB_NAME}\";" \
  -c "CREATE DATABASE \"${DB_NAME}\";" >/dev/null

compose exec -T postgres pg_restore \
  --clean --if-exists --no-owner --no-privileges -U "$DB_USER" -d "$DB_NAME" \
  < "$DUMP_FILE"

log "== 5/6 Restaurando storage =="
STORAGE_PROVIDER="$(env_get STORAGE_PROVIDER)"
STORAGE_BUCKET="$(env_get STORAGE_BUCKET)"
if [ -n "$STORAGE_SRC" ] && [ "$STORAGE_PROVIDER" = "s3" ] && [ -n "$STORAGE_BUCKET" ]; then
  command -v rclone >/dev/null 2>&1 || die "rclone não instalado (necessário para restaurar o storage)."
  export RCLONE_CONFIG_SRC_TYPE=s3
  SRC_ACCESS_KEY="$(env_get STORAGE_ACCESS_KEY_ID)"
  SRC_SECRET_KEY="$(env_get STORAGE_SECRET_ACCESS_KEY)"
  SRC_ENDPOINT="$(env_get STORAGE_ENDPOINT)"
  SRC_REGION="$(env_get STORAGE_REGION)"
  [ -n "$SRC_ACCESS_KEY" ] && export RCLONE_CONFIG_SRC_ACCESS_KEY_ID="$SRC_ACCESS_KEY"
  [ -n "$SRC_SECRET_KEY" ] && export RCLONE_CONFIG_SRC_SECRET_ACCESS_KEY="$SRC_SECRET_KEY"
  [ -n "$SRC_ENDPOINT" ] && export RCLONE_CONFIG_SRC_ENDPOINT="$SRC_ENDPOINT"
  [ -n "$SRC_REGION" ] && export RCLONE_CONFIG_SRC_REGION="$SRC_REGION"
  rclone sync "$STORAGE_SRC/" "src:${STORAGE_BUCKET}" --transfers 8 --checkers 16
else
  log "AVISO: storage não restaurado (sem snapshot no repositório ou bucket não configurado)."
fi

log "== 6/6 Subindo serviços =="
compose up -d api web worker scheduler >/dev/null 2>&1 || true

log "Restore concluído."
log "Recomenda-se validar login/dados e, se o dump for mais antigo que a imagem, rodar: alembic upgrade head."

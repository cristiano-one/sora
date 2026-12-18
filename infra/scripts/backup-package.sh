#!/usr/bin/env bash
# ==============================================================================
# Sora — Gera pacote de backup portátil (dump + storage) no servidor
# ==============================================================================
# Cria um arquivo .tar autocontido com: dump do PostgreSQL (formato custom),
# snapshot do bucket de storage (prontuários/anexos) e MANIFEST.txt com SHA-256
# e tamanhos. É o lado SERVIDOR do backup-to-local.sh (pode ser usado sozinho).
#
# Uso (no servidor, como usuário de deploy — não precisa de root):
#   ./infra/scripts/backup-package.sh              # base + storage
#   ./infra/scripts/backup-package.sh --db-only    # só a base
#   ./infra/scripts/backup-package.sh --out-dir=/caminho
#
# Saída (stdout): três linhas para o lado local conferir:
#   TAR_PATH=/caminho/sora-AAAAMMDD-HHMMSS.tar
#   TAR_SHA256=<sha256 do .tar>
#   TAR_BYTES=<tamanho em bytes>
#
# NOTA: o pacote NÃO inclui o .env (segredos). Para DR completo com segredos,
# use o backup.sh (restic), que inclui o .env criptografado.
# ==============================================================================

set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=common.sh
source "$SCRIPT_DIR/common.sh"

require_env_file
cd "$SORA_ROOT"

DB_ONLY=0
OUT_DIR="${BACKUP_LOCAL_DIR:-$SORA_ROOT/backups/local}"

for a in "$@"; do
  case "$a" in
    --db-only) DB_ONLY=1 ;;
    --out-dir=*) OUT_DIR="${a#*=}" ;;
    -*) die "opção desconhecida: $a (use --db-only ou --out-dir=...)" ;;
  esac
done

DB_NAME="$(env_get POSTGRES_DB)"
DB_USER="$(env_get POSTGRES_USER)"
case "$DB_NAME" in ''|*[!A-Za-z0-9_]*) die "POSTGRES_DB inválido no .env: '$DB_NAME'" ;; esac
case "$DB_USER" in ''|*[!A-Za-z0-9_]*) die "POSTGRES_USER inválido no .env: '$DB_USER'" ;; esac

TS="$(date +%Y%m%d-%H%M%S)"
STAGE="$OUT_DIR/sora-$TS"
install -d -m 700 "$STAGE"
cleanup_stage() { rm -rf "$STAGE"; }
trap cleanup_stage EXIT
HOSTNAME_TAG="$(hostname -s 2>/dev/null || echo 'sora-server')"

log "== pg_dump =="
compose exec -T postgres sh -c 'exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' \
  > "$STAGE/sora-$TS.dump.tmp"
mv "$STAGE/sora-$TS.dump.tmp" "$STAGE/sora-$TS.dump"
chmod 600 "$STAGE/sora-$TS.dump"
[ -s "$STAGE/sora-$TS.dump" ] || die "backup vazio."
compose exec -T postgres pg_restore --list < "$STAGE/sora-$TS.dump" >/dev/null \
  || die "dump inválido (pg_restore --list falhou)."

STORAGE_OBJECTS=0
if [ "$DB_ONLY" -ne 1 ]; then
  STORAGE_PROVIDER="$(env_get STORAGE_PROVIDER)"
  STORAGE_BUCKET="$(env_get STORAGE_BUCKET)"
  if [ "$STORAGE_PROVIDER" = "s3" ] && [ -n "$STORAGE_BUCKET" ]; then
    log "== rclone sync do storage =="
    command -v rclone >/dev/null 2>&1 || die "rclone não instalado (necessário para o storage)."
    rclone_src_env
    install -d -m 700 "$STAGE/storage-snapshot"
    rclone sync "src:${STORAGE_BUCKET}" "$STAGE/storage-snapshot/" \
      --transfers 8 --checkers 16
    STORAGE_OBJECTS="$(find "$STAGE/storage-snapshot" -type f | wc -l)"
  else
    log "AVISO: storage não configurado — pacote terá apenas a base."
  fi
fi

log "== MANIFEST e tar =="
DUMP_SHA="$(sha256sum "$STAGE/sora-$TS.dump" | awk '{print $1}')"
DUMP_BYTES="$(stat -c %s "$STAGE/sora-$TS.dump")"
{
  echo "format=1"
  echo "created_at=$(date -Is)"
  echo "hostname=$HOSTNAME_TAG"
  echo "dump_file=sora-$TS.dump"
  echo "dump_sha256=$DUMP_SHA"
  echo "dump_bytes=$DUMP_BYTES"
  echo "storage_objects=$STORAGE_OBJECTS"
} > "$STAGE/MANIFEST.txt"

TAR="$OUT_DIR/sora-$TS.tar"
tar -C "$STAGE" -cf "$TAR" .
chmod 600 "$TAR"

TAR_SHA="$(sha256sum "$TAR" | awk '{print $1}')"
TAR_BYTES="$(stat -c %s "$TAR")"
printf 'TAR_PATH=%s\nTAR_SHA256=%s\nTAR_BYTES=%s\n' "$TAR" "$TAR_SHA" "$TAR_BYTES"

#!/usr/bin/env bash
# ==============================================================================
# Sora — Baixa um backup fiel (base + storage) do servidor para a MÁQUINA LOCAL
# ==============================================================================
# Executar no seu computador, NÃO no servidor. Gera o pacote no nó (via
# backup-package.sh) e baixa por SSH com conferência de tamanho e SHA-256.
#
# Uso: backup-to-local.sh <host-ssh> [opções]
#   host-ssh   origem: alias do ~/.ssh/config ou usuario@ip
#
# Opções:
#   --db-only        só a base (pg_dump), sem o storage/anexos
#   --dir=CAMINHO    diretório de destino local (default: $SORA_BACKUPS_DIR)
#   --out=ARQUIVO    caminho/nome exato do arquivo de saída
#   --remote-base=P  caminho do repo no nó (default: /opt/sora)
#   --no-verify      pula a conferência de tamanho/SHA-256 ao final
#   --force          sobrescreve um arquivo de destino já existente
#   --keep-remote    não apaga o .tar do staging do nó ao final
#
# O arquivo sai com o mesmo nome do pacote gerado no nó (sora-<data>.tar) para
# o restore-from-local.sh (futuro) achar sozinho. O download usa rsync
# --partial --inplace: uma queda no meio retoma de onde parou (rode de novo).
# ==============================================================================

set -euo pipefail

BACKUPS_ROOT="${SORA_BACKUPS_DIR:-$HOME/Backups/sora}"
REMOTE_BASE="/opt/sora"
OUT_DIR=""
OUT_FILE=""
VERIFY=1
FORCE=0
DB_ONLY=0
KEEP_REMOTE=0
ARGS=()

for a in "$@"; do
  case "$a" in
    --dir=*)         OUT_DIR="${a#*=}" ;;
    --out=*)         OUT_FILE="${a#*=}" ;;
    --remote-base=*) REMOTE_BASE="${a#*=}" ;;
    --db-only)       DB_ONLY=1 ;;
    --no-verify)     VERIFY=0 ;;
    --force)         FORCE=1 ;;
    --keep-remote)   KEEP_REMOTE=1 ;;
    -*) echo "ERRO: opção desconhecida '$a'" >&2; exit 1 ;;
    *)  ARGS+=("$a") ;;
  esac
done

if [[ ${#ARGS[@]} -ne 1 ]]; then
  grep '^# ' "$0" | head -22
  exit 1
fi
SSH_HOST="${ARGS[0]}"

for bin in ssh rsync; do
  command -v "$bin" >/dev/null || { echo "ERRO: '$bin' não encontrado no PATH local" >&2; exit 1; }
done
if (( VERIFY )) && ! command -v sha256sum >/dev/null; then
  echo "AVISO: sha256sum não encontrado — a conferência do hash será pulada." >&2
  VERIFY=0
fi

human() { numfmt --to=iec --suffix=B "$1" 2>/dev/null || echo "$1 bytes"; }

REMOTE_SCRIPT="$REMOTE_BASE/infra/scripts/backup-package.sh"
REMOTE_OPTS=()
(( DB_ONLY )) && REMOTE_OPTS+=(--db-only)

echo "== 1/4 Verificando o nó"
PREFLIGHT=$(ssh -n "$SSH_HOST" "
    test -x '$REMOTE_SCRIPT' && echo SCRIPT_OK || echo SCRIPT_MISSING
    df -B1 --output=avail '$REMOTE_BASE' 2>/dev/null | tail -1
")
mapfile -t PF <<< "$PREFLIGHT"
if [[ "${PF[0]}" != "SCRIPT_OK" ]]; then
  echo "ERRO: $REMOTE_SCRIPT não existe ou não é executável em $SSH_HOST." >&2
  echo "      Atualize o repo no nó (git pull em $REMOTE_BASE) e garanta o chmod +x." >&2
  exit 1
fi
echo "   ok — $REMOTE_SCRIPT presente; livre no nó: $(human "${PF[1]:-0}")"

echo "== 2/4 Gerando o pacote no nó (pode demorar)"
REMOTE_CMD=$(printf '%q ' "$REMOTE_SCRIPT" "${REMOTE_OPTS[@]}")
if ! REMOTE_OUT=$(ssh -n "$SSH_HOST" "$REMOTE_CMD </dev/null"); then
  echo "ERRO: a geração do backup no nó falhou — mensagens acima." >&2
  exit 1
fi

TAR_PATH="$(printf '%s\n' "$REMOTE_OUT" | grep '^TAR_PATH=' | head -n1 | cut -d= -f2-)"
TAR_SHA="$(printf '%s\n' "$REMOTE_OUT" | grep '^TAR_SHA256=' | head -n1 | cut -d= -f2-)"
TAR_BYTES="$(printf '%s\n' "$REMOTE_OUT" | grep '^TAR_BYTES=' | head -n1 | cut -d= -f2-)"
[[ -n "$TAR_PATH" && -n "$TAR_SHA" && -n "$TAR_BYTES" ]] || {
  echo "ERRO: o nó não reportou TAR_PATH/SHA256/BYTES — geração interrompida." >&2
  exit 1
}

if [[ -z "$OUT_FILE" ]]; then
  [[ -n "$OUT_DIR" ]] || OUT_DIR="$BACKUPS_ROOT"
  OUT_FILE="$OUT_DIR/$(basename "$TAR_PATH")"
fi
mkdir -p "$(dirname "$OUT_FILE")"
if [[ -e "$OUT_FILE" && $FORCE -eq 0 ]]; then
  echo "ERRO: '$OUT_FILE' já existe (use --force para sobrescrever)" >&2
  exit 1
fi

echo "   pacote ...: $(basename "$TAR_PATH") ($(human "$TAR_BYTES"))"
echo "   destino ..: $OUT_FILE"

PART="$OUT_FILE.part"
cleanup_part() {
  local rc=$?
  if (( rc != 0 )) && [[ -f "$PART" ]]; then
    echo "AVISO: descartando o parcial ($(human "$(stat -c %s "$PART" 2>/dev/null || echo 0)"))." >&2
    rm -f "$PART"
  fi
}
trap cleanup_part EXIT

echo "== 3/4 Baixando ($(human "$TAR_BYTES"))"
rsync --partial --inplace --progress --human-readable \
  "$SSH_HOST:$TAR_PATH" "$PART"

[[ -s "$PART" ]] || { echo "ERRO: o download não produziu nada." >&2; exit 1; }

if (( VERIFY )); then
  echo "== 4/4 Conferindo tamanho e SHA-256"
  LOCAL_BYTES=$(stat -c %s "$PART")
  if [[ "$LOCAL_BYTES" != "$TAR_BYTES" ]]; then
    echo "ERRO: tamanho não bate — nó: $TAR_BYTES, aqui: $LOCAL_BYTES (stream truncado)." >&2
    exit 1
  fi
  LOCAL_SHA=$(sha256sum "$PART" | cut -d' ' -f1)
  if [[ "$LOCAL_SHA" != "$TAR_SHA" ]]; then
    echo "ERRO: SHA-256 não bate — nó: $TAR_SHA, aqui: $LOCAL_SHA." >&2
    exit 1
  fi
  echo "   ok: tamanho e sha256 conferem com o nó"
else
  echo "== 4/4 (--no-verify: tamanho e SHA-256 não conferidos)"
fi

mv "$PART" "$OUT_FILE"

if (( KEEP_REMOTE )); then
  echo "Pacote mantido no nó: $TAR_PATH (--keep-remote)."
else
  ssh -n "$SSH_HOST" "rm -f '$TAR_PATH'" 2>/dev/null || \
    echo "AVISO: não consegui remover $TAR_PATH no nó — remova à mão." >&2
fi

echo
echo "Backup salvo: $OUT_FILE ($(human "$TAR_BYTES"))"
echo "Conteúdo: dump do PostgreSQL + storage-snapshot (se não --db-only) + MANIFEST.txt"

#!/usr/bin/env bash
# ==============================================================================
# Funções compartilhadas pelos scripts de infraestrutura do Sora
# ==============================================================================
# Uso: source "$(dirname "$0")/common.sh"

set -Eeuo pipefail

SORA_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SORA_ENV_FILE="${SORA_ENV_FILE:-$SORA_ROOT/.env}"

log() {
  printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >&2
}

die() {
  log "ERRO: $*"
  exit 1
}

require_root() {
  [ "$(id -u)" -eq 0 ] || die "execute como root (sudo)."
}

require_env_file() {
  [ -f "$SORA_ENV_FILE" ] || die "arquivo .env não encontrado em $SORA_ENV_FILE (rode o bootstrap-server.sh)."
  local perms
  perms="$(stat -c '%a' "$SORA_ENV_FILE")"
  case "$perms" in
    600|400) ;;
    *) log "AVISO: $SORA_ENV_FILE com permissões $perms (recomendado: 600)." ;;
  esac
}

# Lê o valor de uma variável do .env (primeira ocorrência), sem exportar segredos
# e sem interpretar o arquivo como shell. Remove aspas simples/duplas que envolvam
# o valor. Devolve vazio se a variável não existir.
env_get() {
  local key="$1" line val
  line="$(grep -E "^${key}=" "$SORA_ENV_FILE" 2>/dev/null | tail -n1 || true)"
  val="${line#*=}"
  case "$val" in
    \"*\"|\'*\') val="${val#?}"; val="${val%?}" ;;
  esac
  printf '%s' "$val"
}

# Configura o remote rclone "src" a partir das variáveis STORAGE_* do .env.
# Use com: rclone sync "src:${STORAGE_BUCKET}" <destino>. Valide antes que
# STORAGE_PROVIDER=s3 e STORAGE_BUCKET não são vazios.
rclone_src_env() {
  local key secret endpoint region
  export RCLONE_CONFIG_SRC_TYPE=s3
  key="$(env_get STORAGE_ACCESS_KEY_ID)"
  secret="$(env_get STORAGE_SECRET_ACCESS_KEY)"
  endpoint="$(env_get STORAGE_ENDPOINT)"
  region="$(env_get STORAGE_REGION)"
  [ -n "$key" ] && export RCLONE_CONFIG_SRC_ACCESS_KEY_ID="$key"
  [ -n "$secret" ] && export RCLONE_CONFIG_SRC_SECRET_ACCESS_KEY="$secret"
  [ -n "$endpoint" ] && export RCLONE_CONFIG_SRC_ENDPOINT="$endpoint"
  [ -n "$region" ] && export RCLONE_CONFIG_SRC_REGION="$region"
}

# Monta os argumentos de compose a partir de COMPOSE_FILES (separado por ':').
# Padrão: infra/compose/docker-compose.prod.yml
compose_args() {
  local files="${COMPOSE_FILES:-infra/compose/docker-compose.prod.yml}"
  local parts=() f
  IFS=':' read -r -a parts <<< "$files"
  for f in "${parts[@]}"; do
    [[ "$f" = /* ]] || f="$SORA_ROOT/$f"
    printf '%s\n' -f "$f"
  done
}

compose() {
  local args=()
  while IFS= read -r token; do
    args+=("$token")
  done < <(compose_args)

  docker compose --env-file "$SORA_ENV_FILE" "${args[@]}" "$@"
}

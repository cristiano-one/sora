"""Configurações centralizadas da API (pydantic-settings)."""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

# `config.py` está em services/api/app/core/config.py.
BASE_DIR = Path(__file__).resolve().parents[2]  # services/api
REPO_ROOT = BASE_DIR.parents[1]  # raiz do monorepo (sora/)

# Considera apenas arquivos .env que existem (dev local pode não ter copiado o .env).
_ENV_FILES = tuple(p for p in (REPO_ROOT / ".env", BASE_DIR / ".env") if p.exists())


class Settings(BaseSettings):
    """Configurações carregadas do ambiente e, opcionalmente, do arquivo `.env`."""

    model_config = SettingsConfigDict(
        env_file=_ENV_FILES or None,
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # Aplicação
    app_name: str = "Sora Studio API"
    app_env: str = "development"
    app_debug: bool = True
    log_level: str = "DEBUG"
    api_v1_prefix: str = "/api/v1"
    default_tenant_timezone: str = "America/Sao_Paulo"
    public_booking_base_url: str = "http://localhost:3000"
    web_base_url: str = "http://localhost:3000"
    internal_api_token: str = "dev-internal-token"
    payment_provider: str = "mock"
    payment_pix_key: str = "pix@sora.local"
    payment_merchant_name: str = "SORA STUDIO"
    payment_merchant_city: str = "SAO PAULO"
    payment_subscription_ttl_minutes: int = 30
    # Feature flag do WhatsApp Tech Provider / Embedded Signup. Quando "false",
    # a aba de conexão Meta some do painel (usar até a aprovação da Meta).
    whatsapp_enabled: bool = True
    whatsapp_provider: str = "mock"
    whatsapp_meta_token: str = ""
    whatsapp_meta_phone_number_id: str = ""
    whatsapp_app_id: str = ""
    whatsapp_app_secret: str = ""
    whatsapp_config_id: str = ""
    whatsapp_verify_token: str = ""
    whatsapp_graph_version: str = "v27.0"
    # Conexão manual de número de teste Meta (homologação); nunca em produção.
    whatsapp_test_number_enabled: bool = False
    groq_base_url: str = "https://api.groq.com/openai/v1"
    # Timeout padrão de chamadas de chat (o antigo 3.5s causava falsos negativos)
    groq_timeout_seconds: float = 20.0
    # Reescrita no WhatsApp: curta para não segurar o webhook
    groq_rewrite_timeout_seconds: float = 8.0
    # Teste de conexão e agente de comandos: mais tolerante a latência
    groq_test_timeout_seconds: float = 30.0
    groq_max_retries: int = 2
    groq_models_cache_seconds: int = 3600
    groq_transcription_model: str = "whisper-large-v3-turbo"
    groq_audio_max_bytes: int = 10 * 1024 * 1024
    # Memória curta da Central de Comando (por usuário + conversa)
    ai_command_history_ttl_seconds: int = 1800
    ai_command_history_max_messages: int = 20
    ai_command_history_recent_messages: int = 10
    ai_command_history_summary_max_chars: int = 700
    # Tempo máximo de uma execução do agente (independente do provedor)
    ai_command_timeout_seconds: float = 45.0
    # Privacidade da SORA IA (pseudonimização reversível / PiiVault)
    ai_privacy_enabled: bool = True
    ai_privacy_ttl_seconds: int = 900
    ai_privacy_ner_mode: str = "off"
    # Agente de atendimento do WhatsApp (PydanticAI + tools de leitura/link)
    ai_whatsapp_agent_enabled: bool = True
    ai_whatsapp_agent_timeout_seconds: float = 8.0

    # Infraestrutura (portas do HOST do compose de dev; ver .env.example)
    database_url: str = "postgresql+asyncpg://sora_app:sora_app_dev_only@127.0.0.1:5433/sora"
    migration_database_url: str = "postgresql+asyncpg://sora:sora_dev_only@127.0.0.1:5433/sora"
    redis_url: str = "redis://:sora_dev_only@127.0.0.1:6380/0"

    # Segurança / Autenticação
    jwt_secret_key: str = "change-me-in-production-at-least-32-bytes"
    jwt_algorithm: str = "HS256"
    jwt_access_token_expire_minutes: int = 15
    jwt_refresh_token_expire_days: int = 7
    jwt_refresh_reuse_grace_seconds: int = 30
    jwt_issuer: str = "sora-api"
    jwt_audience: str = "sora-clients"
    system_admin_password: str = ""

    # Storage privado (local assinado em dev; S3/MinIO/R2 em produção)
    storage_provider: str = "local"
    storage_bucket: str = "sora-private"
    storage_region: str = "us-east-1"
    storage_endpoint: str | None = "http://127.0.0.1:9000"
    storage_access_key_id: str = "sora_minio"
    storage_secret_access_key: str = "sora_minio_dev_only"
    storage_presigned_url_ttl_seconds: int = 60
    storage_local_path: str = "var/storage-private"
    storage_max_attachment_bytes: int = 10 * 1024 * 1024
    encryption_key: str = "change-me-encryption-key"

    # E-mail transacional (mock em dev; SMTP em produção)
    email_provider: str = "mock"
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    email_from: str = "noreply@sora.localhost"

    # Workers agendados / fila assíncrona
    scheduler_interval_seconds: int = 300
    scheduler_run_once: bool = False
    scheduler_run_on_start: bool = True
    scheduler_lock_ttl_seconds: int = 900
    scheduler_jobs: str = "birthday_credits,automations"
    worker_queue_name: str = "default"
    queue_poll_interval_seconds: float = 5.0
    queue_batch_size: int = 10
    queue_lock_ttl_seconds: int = 60
    queue_max_attempts: int = 3
    queue_dedupe_ttl_seconds: int = 86400
    queue_run_once: bool = False


@lru_cache
def get_settings() -> Settings:
    """Retorna a instância única (cacheada) das configurações."""
    return Settings()


settings = get_settings()

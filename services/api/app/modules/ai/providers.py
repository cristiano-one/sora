"""Fábrica de modelos de chat por provedor de IA.

As regras comuns do agente (timeout, limite de tokens, temperatura e saída em
texto) ficam fora deste módulo. Cada provedor implementa apenas o que é
específico do seu SDK/API, mantendo o agente independente de Groq/OpenAI.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import TYPE_CHECKING, Protocol

from app.core.config import settings
from app.core.crypto import decrypt_text
from pydantic_ai.models import Model
from pydantic_ai.models.groq import GroqModel, GroqModelSettings
from pydantic_ai.providers.groq import GroqProvider

if TYPE_CHECKING:
    from app.models import TenantSettings

logger = logging.getLogger(__name__)

DEFAULT_MAX_TOKENS = 2000
FALLBACK_MAX_TOKENS = 3000
DEFAULT_TEMPERATURE = 0.2
FALLBACK_TEMPERATURE = 0.0


class ChatProviderError(Exception):
    """Falha controlada na comunicação com o provedor de IA."""


@dataclass(frozen=True)
class ChatModelOptions:
    """Configuração comum a qualquer modelo de chat."""

    max_tokens: int = DEFAULT_MAX_TOKENS
    temperature: float = DEFAULT_TEMPERATURE


class ChatModelProvider(Protocol):
    """Contrato mínimo para um provedor de modelos de chat."""

    name: str
    preferred_models: tuple[str, ...]

    def build_model(
        self,
        *,
        model_name: str,
        api_key: str,
        options: ChatModelOptions,
    ) -> Model: ...

    async def list_models(self, *, api_key: str) -> list[str]: ...


def _groq_model_settings(
    model_name: str,
    options: ChatModelOptions,
) -> GroqModelSettings:
    """Configuração da Groq, com ajustes apenas para modelos de raciocínio."""
    model_settings = GroqModelSettings(
        timeout=settings.groq_test_timeout_seconds,
        max_tokens=options.max_tokens,
        temperature=options.temperature,
    )
    if model_name.startswith("openai/gpt-oss"):
        # O gpt-oss na Groq não aceita `reasoning_format`; `include_reasoning`
        # evita que o raciocínio seja devolvido junto com a resposta final.
        model_settings["extra_body"] = {"include_reasoning": False}
        model_settings["groq_reasoning_effort"] = "low"
    return model_settings


class GroqChatModelProvider:
    """Provedor Groq (API compatível com OpenAI)."""

    name: str = "groq"
    preferred_models: tuple[str, ...] = (
        "openai/gpt-oss-120b",
        "openai/gpt-oss-20b",
        "qwen/qwen3.8-27b",
        "llama-3.3-70b-versatile",
        "llama-3.1-8b-instant",
        "moonshotai/kimi-k2-instruct",
    )

    def build_model(
        self,
        *,
        model_name: str,
        api_key: str,
        options: ChatModelOptions,
    ) -> Model:
        from app.integrations.groq import sdk_base_url

        return GroqModel(
            model_name,
            provider=GroqProvider(
                api_key=api_key,
                base_url=sdk_base_url(),
            ),
            settings=_groq_model_settings(model_name, options),
        )

    async def list_models(self, *, api_key: str) -> list[str]:
        from app.integrations.groq import GroqError, list_models

        try:
            return await list_models(api_key=api_key)
        except GroqError as exc:
            raise ChatProviderError(str(exc)) from exc


# Registro dos provedores habilitados. Para adicionar a OpenAI, basta
# implementar ChatModelProvider e registrar a instância aqui; o agente e os
# comandos não precisam conhecer detalhes do provedor.
PROVIDERS: dict[str, ChatModelProvider] = {
    "groq": GroqChatModelProvider(),
}


def get_chat_provider(name: str | None) -> ChatModelProvider | None:
    return PROVIDERS.get((name or "").strip().lower())


def supported_chat_providers() -> set[str]:
    return set(PROVIDERS)


def preferred_chat_models(provider_name: str | None) -> tuple[str, ...]:
    provider = get_chat_provider(provider_name)
    return provider.preferred_models if provider is not None else ()


def build_chat_model(
    tenant_settings: TenantSettings,
    *,
    fallback: bool = False,
) -> Model:
    """Monta o modelo do provedor configurado usando opções padronizadas."""
    provider = get_chat_provider(tenant_settings.ai_provider)
    if provider is None:
        raise ValueError(
            "A SORA IA está em modo determinístico. Configure um provedor de "
            "IA em Configurações > Agente."
        )
    if not tenant_settings.ai_api_key_encrypted:
        raise ValueError("Cadastre a chave do provedor de IA para usar a SORA IA.")

    api_key = decrypt_text(tenant_settings.ai_api_key_encrypted)
    options = ChatModelOptions(
        max_tokens=FALLBACK_MAX_TOKENS if fallback else DEFAULT_MAX_TOKENS,
        temperature=FALLBACK_TEMPERATURE if fallback else DEFAULT_TEMPERATURE,
    )
    return provider.build_model(
        model_name=tenant_settings.ai_model,
        api_key=api_key,
        options=options,
    )


async def list_chat_models(tenant_settings: TenantSettings) -> list[str]:
    """Lista os modelos de chat do provedor configurado."""
    provider = get_chat_provider(tenant_settings.ai_provider)
    if provider is None:
        raise ChatProviderError("Provedor de IA não configurado.")
    if not tenant_settings.ai_api_key_encrypted:
        raise ChatProviderError("Chave do provedor de IA não configurada.")
    try:
        api_key = decrypt_text(tenant_settings.ai_api_key_encrypted)
    except ValueError as exc:
        raise ChatProviderError(
            "A chave do provedor de IA armazenada não pôde ser lida. "
            "Salve a chave novamente em Configurações > Agente."
        ) from exc
    return await provider.list_models(api_key=api_key)

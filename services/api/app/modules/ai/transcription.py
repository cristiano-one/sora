"""Transcrição de áudio dos comandos da SORA IA (Whisper na Groq)."""

from __future__ import annotations

import logging
from collections.abc import Iterable
from uuid import UUID

from app.core.auth.dependencies import Principal
from app.core.config import settings
from app.core.crypto import decrypt_text
from app.integrations.groq import GroqError, transcribe_audio
from app.models import TenantSettings
from app.modules.ai.privacy import PiiEntityType, PiiVault
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession

logger = logging.getLogger(__name__)

ALLOWED_AUDIO_TYPES = {
    "audio/webm",
    "audio/ogg",
    "audio/mpeg",
    "audio/mp3",
    "audio/mp4",
    "audio/m4a",
    "audio/x-m4a",
    "audio/wav",
    "audio/x-wav",
    "video/webm",
}


class AiTranscriptionError(Exception):
    """Falha controlada na transcrição do comando de voz."""


async def redact_transcript_for_llm(
    redis: Redis | None,
    *,
    tenant_id: UUID,
    session_id: str,
    text: str,
    known_entities: Iterable[tuple[str | None, PiiEntityType]] | None = None,
) -> str:
    """Redige a transcrição antes de encaminhá-la a qualquer LLM subsequente.

    A interface humana continua recebendo o texto bruto para conferência; o
    texto redigido (com tokens do cofre cifrado) é o único que pode seguir
    para o modelo.
    """
    if not settings.ai_privacy_enabled or not text:
        return text
    if redis is not None:
        vault = await PiiVault.load(
            redis,
            tenant_id=tenant_id,
            scope="transcription",
            session_id=session_id,
        )
    else:
        vault = PiiVault.ephemeral(
            tenant_id=tenant_id,
            scope="transcription",
            session_id=session_id,
        )
    redacted = vault.redact_text(text, known_entities=known_entities)
    if vault.has_entries:
        await vault.save()
    return redacted


async def transcribe_command_audio(
    session: AsyncSession,
    *,
    principal: Principal,
    filename: str,
    content_type: str,
    data: bytes,
    redis: Redis | None = None,
    session_id: str | None = None,
    redact_for_llm: bool = False,
) -> str:
    """Valida o áudio e transcreve com a chave da própria clínica.

    Por padrão devolve o texto bruto para o humano conferir. Quando
    ``redact_for_llm=True``, devolve o texto já tokenizado no cofre para envio
    a um LLM subsequente (sem expor a PII real).
    """
    tenant_settings = await session.get(TenantSettings, principal.tenant_id)
    if (
        tenant_settings is None
        or tenant_settings.ai_provider != "groq"
        or not tenant_settings.ai_api_key_encrypted
    ):
        raise AiTranscriptionError(
            "Configure o provedor Groq e a chave em Configurações > Agente "
            "para usar comandos por voz."
        )

    if not data:
        raise AiTranscriptionError("O áudio enviado está vazio.")
    if len(data) > settings.groq_audio_max_bytes:
        raise AiTranscriptionError("Áudio muito grande. Envie até 10 MB.")
    normalized_type = (content_type or "").split(";")[0].strip().lower()
    if (
        normalized_type
        and normalized_type not in ALLOWED_AUDIO_TYPES
        and normalized_type != "application/octet-stream"
    ):
        raise AiTranscriptionError(f"Formato de áudio não suportado ({normalized_type}).")

    if normalized_type in ("", "application/octet-stream"):
        extension = (filename or "").rsplit(".", 1)[-1].lower()
        audio_type = {
            "mp4": "audio/mp4",
            "m4a": "audio/m4a",
            "webm": "audio/webm",
            "ogg": "audio/ogg",
            "wav": "audio/wav",
            "mp3": "audio/mpeg",
        }.get(extension, "audio/webm")
    else:
        audio_type = normalized_type

    logger.info(
        "Transcrição de voz: tenant=%s type=%s bytes=%s model=%s",
        principal.tenant_id,
        audio_type,
        len(data),
        tenant_settings.ai_transcription_model or settings.groq_transcription_model,
    )

    try:
        api_key = decrypt_text(tenant_settings.ai_api_key_encrypted)
    except ValueError as exc:
        raise AiTranscriptionError(
            "A chave da Groq armazenada é inválida. Cadastre novamente."
        ) from exc

    safe_extensions = {
        "audio/webm": "webm",
        "audio/ogg": "ogg",
        "audio/mpeg": "mp3",
        "audio/mp3": "mp3",
        "audio/mp4": "m4a",
        "audio/m4a": "m4a",
        "audio/x-m4a": "m4a",
        "audio/wav": "wav",
        "audio/x-wav": "wav",
        "video/webm": "webm",
    }
    safe_filename = f"audio.{safe_extensions.get(audio_type, 'webm')}"
    try:
        transcript = await transcribe_audio(
            api_key=api_key,
            model=(tenant_settings.ai_transcription_model or settings.groq_transcription_model),
            filename=safe_filename,
            content_type=audio_type,
            data=data,
        )
    except GroqError as exc:
        logger.warning(
            "Groq recusou a transcrição (tenant=%s, tipo=%s, erro=%s)",
            principal.tenant_id,
            audio_type,
            type(exc).__name__,
        )
        raise AiTranscriptionError(str(exc)) from exc

    if redact_for_llm:
        return await redact_transcript_for_llm(
            redis,
            tenant_id=principal.tenant_id,
            session_id=session_id or str(principal.user_id),
            text=transcript,
        )
    return transcript

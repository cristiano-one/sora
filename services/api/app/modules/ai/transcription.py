"""Transcrição de áudio dos comandos da SORA IA (Whisper na Groq)."""

from __future__ import annotations

import logging

from app.core.auth.dependencies import Principal
from app.core.config import settings
from app.core.crypto import decrypt_text
from app.integrations.groq import GroqError, transcribe_audio
from app.models import TenantSettings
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


async def transcribe_command_audio(
    session: AsyncSession,
    *,
    principal: Principal,
    filename: str,
    content_type: str,
    data: bytes,
) -> str:
    """Valida o áudio e transcreve com a chave da própria clínica."""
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
        "Transcrição de voz: tenant=%s file=%s type=%s bytes=%s model=%s",
        principal.tenant_id,
        filename,
        content_type,
        len(data),
        tenant_settings.ai_transcription_model or settings.groq_transcription_model,
    )

    try:
        api_key = decrypt_text(tenant_settings.ai_api_key_encrypted)
    except ValueError as exc:
        raise AiTranscriptionError(
            "A chave da Groq armazenada é inválida. Cadastre novamente."
        ) from exc

    try:
        return await transcribe_audio(
            api_key=api_key,
            model=(tenant_settings.ai_transcription_model or settings.groq_transcription_model),
            filename=filename or "audio.webm",
            content_type=audio_type,
            data=data,
        )
    except GroqError as exc:
        logger.warning(
            "Groq recusou a transcrição (tenant=%s, file=%s): %s",
            principal.tenant_id,
            filename,
            exc,
        )
        raise AiTranscriptionError(str(exc)) from exc

"""Cliente da Groq (API compatível com OpenAI)."""

from __future__ import annotations

import asyncio
import logging

import httpx

from app.core.config import settings

logger = logging.getLogger(__name__)

_USER_AGENT = "Sora-Studio/1.0"


class GroqError(Exception):
    """Falha controlada na chamada à Groq."""


def _base_url() -> str:
    return normalize_base_url(settings.groq_base_url)


def normalize_base_url(value: str) -> str:
    """Aceita base URL, URL de chat, de modelos ou de transcrição."""
    base = (value or "").strip().rstrip("/")
    for suffix in ("/chat/completions", "/audio/transcriptions", "/models"):
        if base.endswith(suffix):
            base = base[: -len(suffix)]
    if base in ("https://api.groq.com", "https://api.groq.com/openai"):
        base = "https://api.groq.com/openai/v1"
    return base


def sdk_base_url() -> str:
    """Base esperada pelo SDK oficial da Groq (sem o sufixo /openai/v1).

    O SDK anexa `/openai/v1/chat/completions` internamente; passar a URL
    compatível completa duplicaria o caminho.
    """
    base = normalize_base_url(settings.groq_base_url)
    if base.endswith("/openai/v1"):
        return base[: -len("/openai/v1")]
    return base


def _chat_url() -> str:
    return f"{_base_url()}/chat/completions"


def _models_url() -> str:
    return f"{_base_url()}/models"


def _transcription_url() -> str:
    return f"{_base_url()}/audio/transcriptions"


def _json_object(response: httpx.Response) -> dict[str, object]:
    try:
        payload = response.json()
    except ValueError:
        return {}
    return payload if isinstance(payload, dict) else {}


def _error_detail(response: httpx.Response) -> str:
    """Extrai a mensagem real da Groq para facilitar o diagnóstico."""
    payload = _json_object(response)
    error = payload.get("error")
    if isinstance(error, dict):
        message = error.get("message")
        code = error.get("code") or error.get("type")
        if isinstance(message, str) and message.strip():
            detail = message.strip()
            if isinstance(code, str) and code.strip():
                return f"{detail} (code: {code.strip()})"
            return detail
    text = response.text.strip()
    return text[:300] if text else ""


def _raise_for_status(response: httpx.Response, model: str) -> None:
    detail = _error_detail(response)
    suffix = f" Detalhe da Groq: {detail}" if detail else ""
    if response.status_code in (401, 403):
        message = "Chave da Groq inválida ou revogada."
    elif response.status_code == 429:
        message = "Limite de uso da Groq atingido. Tente novamente em instantes."
    elif response.status_code == 400:
        message = f"Modelo ou requisição inválida na Groq.{suffix}"
    elif response.status_code >= 500:
        message = f"A Groq está instável no momento.{suffix}"
    else:
        message = f"A Groq não conseguiu responder (HTTP {response.status_code}).{suffix}"
    logger.warning(
        "Groq recusou a chamada (HTTP %s, model=%s, detail=%s)",
        response.status_code,
        model,
        detail[:300],
    )
    raise GroqError(message)


def _retry_delay(response: httpx.Response, attempt: int) -> float:
    retry_after = response.headers.get("retry-after")
    if retry_after:
        try:
            return min(float(retry_after), 15.0)
        except ValueError:
            pass
    return min(1.5 * (attempt + 1), 8.0)


async def _post(
    client: httpx.AsyncClient,
    url: str,
    *,
    headers: dict[str, str],
    model: str,
    json_body: dict[str, object] | None = None,
    files: dict[str, tuple[str, bytes, str]] | None = None,
    data: dict[str, str] | None = None,
) -> httpx.Response:
    """POST com retry para 429/5xx e erros transitórios de rede."""
    last_error: httpx.HTTPError | None = None
    for attempt in range(settings.groq_max_retries + 1):
        try:
            if files is not None:
                response = await client.post(
                    url,
                    headers=headers,
                    files=files,
                    data=data or {},
                )
            else:
                response = await client.post(
                    url,
                    headers=headers,
                    json=json_body or {},
                )
        except httpx.HTTPError as exc:
            last_error = exc
            if attempt >= settings.groq_max_retries:
                break
            delay = min(1.5 * (attempt + 1), 8.0)
            logger.warning(
                "Falha de rede na Groq (model=%s); retry em %.1fs",
                model,
                delay,
            )
            await asyncio.sleep(delay)
            continue

        if (
            response.status_code == 429 or response.status_code >= 500
        ) and attempt < settings.groq_max_retries:
            delay = _retry_delay(response, attempt)
            logger.warning(
                "Groq HTTP %s (model=%s); retry em %.1fs",
                response.status_code,
                model,
                delay,
            )
            await asyncio.sleep(delay)
            continue

        return response

    raise GroqError(
        "Não foi possível falar com a Groq. Verifique a conexão e tente novamente."
    ) from last_error


async def chat_completion(
    *,
    api_key: str,
    model: str,
    messages: list[dict[str, str]],
    temperature: float = 0.4,
    max_tokens: int = 500,
    request_timeout: float | None = None,
) -> str:
    """Executa uma completion e devolve somente o texto da primeira escolha."""
    if not api_key:
        raise GroqError("Chave da Groq não configurada.")
    request_timeout = request_timeout or settings.groq_timeout_seconds
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "User-Agent": _USER_AGENT,
    }
    payload: dict[str, object] = {
        "model": model,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
    }

    async with httpx.AsyncClient(timeout=request_timeout) as client:
        response = await _post(
            client,
            _chat_url(),
            headers=headers,
            model=model,
            json_body=payload,
        )
        # Alguns modelos/contas exigem max_completion_tokens. Espelha o
        # comportamento do sistema de referência: troca e repete uma vez.
        if response.status_code == 400 and "max_completion_tokens" in response.text.lower():
            payload.pop("max_tokens", None)
            payload["max_completion_tokens"] = max_tokens
            response = await _post(
                client,
                _chat_url(),
                headers=headers,
                model=model,
                json_body=payload,
            )

    if not response.is_success:
        _raise_for_status(response, model)

    payload_json = _json_object(response)
    choices = payload_json.get("choices")
    if not isinstance(choices, list) or not choices:
        raise GroqError("A Groq não retornou uma resposta.")
    first = choices[0]
    if not isinstance(first, dict):
        raise GroqError("A Groq retornou uma resposta inválida.")
    message = first.get("message")
    if not isinstance(message, dict):
        raise GroqError("A Groq retornou uma resposta inválida.")
    content = message.get("content")
    if not isinstance(content, str) or not content.strip():
        finish_reason = first.get("finish_reason")
        if finish_reason == "length":
            raise GroqError(
                "A Groq atingiu o limite de tokens antes de gerar o texto. "
                "Tente novamente ou use um modelo sem raciocínio."
            )
        raise GroqError("A Groq retornou uma resposta vazia. Tente novamente ou use outro modelo.")
    return content.strip()


async def list_models(
    *,
    api_key: str,
    request_timeout: float | None = None,
) -> list[str]:
    """Lista os modelos de chat disponíveis para a chave da clínica."""
    if not api_key:
        raise GroqError("Chave da Groq não configurada.")
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "User-Agent": _USER_AGENT,
    }
    async with httpx.AsyncClient(
        timeout=request_timeout or settings.groq_test_timeout_seconds
    ) as client:
        try:
            response = await client.get(_models_url(), headers=headers)
        except httpx.HTTPError as exc:
            raise GroqError("Não foi possível consultar os modelos da Groq.") from exc

    if not response.is_success:
        _raise_for_status(response, "models")

    payload = _json_object(response)
    data = payload.get("data")
    if not isinstance(data, list):
        raise GroqError("A Groq retornou uma lista de modelos inválida.")
    models = sorted(
        {item["id"] for item in data if isinstance(item, dict) and isinstance(item.get("id"), str)}
    )
    if not models:
        raise GroqError("Nenhum modelo disponível para esta chave.")
    return models


async def transcribe_audio(
    *,
    api_key: str,
    model: str,
    filename: str,
    content_type: str,
    data: bytes,
) -> str:
    """Transcreve áudio (Whisper na Groq) e devolve o texto."""
    if not api_key:
        raise GroqError("Chave da Groq não configurada.")
    headers = {
        "Authorization": f"Bearer {api_key}",
        "User-Agent": _USER_AGENT,
    }
    async with httpx.AsyncClient(timeout=max(settings.groq_test_timeout_seconds, 30.0)) as client:
        response = await _post(
            client,
            _transcription_url(),
            headers=headers,
            model=model,
            files={
                "file": (
                    filename or "audio.webm",
                    data,
                    content_type or "audio/webm",
                )
            },
            data={
                "model": model,
                "language": "pt",
                "response_format": "json",
            },
        )

    if not response.is_success:
        _raise_for_status(response, model)

    payload = _json_object(response)
    text = payload.get("text")
    if not isinstance(text, str) or not text.strip():
        raise GroqError("A Groq não retornou texto para o áudio.")
    return text.strip()

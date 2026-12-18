"""Execução dos comandos da SORA IA (agente + confirmação de rascunhos)."""

from __future__ import annotations

import json
import logging
import re
import unicodedata
from datetime import date, datetime, timedelta
from types import SimpleNamespace
from typing import Any, cast
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from app.api.schemas.finance import (
    FinancialEntryCreateRequest,
    FinancialEntryResponse,
)
from app.core.auth.dependencies import Principal
from app.core.config import settings
from app.core.redis import tenant_key
from app.db.rls import set_tenant_context
from app.models import (
    Appointment,
    AppointmentStatus,
    Client,
    FinancialAccount,
    FinancialEntryStatus,
    FinancialEntryType,
    Tenant,
    TenantSettings,
    User,
    UserRole,
)
from app.modules.agenda.service import (
    AgendaBusyError,
    ForbiddenAgendaError,
    InvalidAppointmentError,
    QuotaUnavailableError,
    SlotUnavailableError,
    create_appointment,
    get_appointment,
    update_appointment,
)
from app.modules.ai.agent import (
    AgentDeps,
    _expense_permission_error,
    consultar_agenda,
    consultar_caixa,
    consultar_meus_horarios_livres,
    consultar_minha_comissao,
    contar_aniversariantes,
    listar_profissionais,
    listar_servicos,
    parse_decimal_amount,
    parse_expense_category,
    parse_expense_status,
    ranking_comissoes,
    relatorio_atendimentos,
    resumo_do_dia,
    resumo_financeiro,
    run_command_agent,
    sanitize_message_history,
)
from app.modules.ai.drafts import (
    DraftAction,
    DraftKind,
    delete_draft,
    load_draft,
)
from app.modules.ai.privacy import (
    PiiEntityType,
    PiiVault,
    register_user_entities,
)
from app.modules.ai.providers import (
    ChatProviderError,
    list_chat_models,
    preferred_chat_models,
    supported_chat_providers,
)
from app.modules.finance.service import (
    FinanceNotFoundError,
    FinanceValidationError,
    create_entry,
)
from pydantic_ai.exceptions import (
    ModelEmptyResponseError,
    ModelNotFoundError,
    ModelRateLimitError,
    ModelRequestRejectedError,
    RunTimedOut,
    ToolRetryError,
    UsageLimitExceeded,
)
from pydantic_ai.messages import (
    ModelMessage,
    ModelMessagesTypeAdapter,
    ModelRequest,
    ModelResponse,
    TextPart,
    ToolReturnPart,
    UserPromptPart,
)
from redis.asyncio import Redis
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

logger = logging.getLogger(__name__)


class AiCommandUnavailableError(Exception):
    """Agente indisponível (provedor mock, sem chave ou falha de configuração)."""


class AiCommandDraftNotFoundError(Exception):
    """Rascunho inexistente ou expirado."""


class AiCommandDraftForbiddenError(Exception):
    """Rascunho pertence a outro usuário."""


class AiCommandExecutionError(Exception):
    """Falha controlada ao executar a ação confirmada."""


class AiCommandRateLimitError(AiCommandExecutionError):
    """O provedor de IA atingiu o limite de uso do plano."""


def _history_key(
    tenant_id: UUID,
    user_id: UUID,
    conversation_id: UUID,
) -> str:
    return tenant_key(
        tenant_id,
        "ai",
        "command",
        str(user_id),
        str(conversation_id),
    )


def _history_summary_key(
    tenant_id: UUID,
    user_id: UUID,
    conversation_id: UUID,
) -> str:
    return f"{_history_key(tenant_id, user_id, conversation_id)}:summary"


def _memory_key(
    tenant_id: UUID,
    user_id: UUID,
    conversation_id: UUID,
) -> str:
    return f"{_history_key(tenant_id, user_id, conversation_id)}:memory"


async def clear_command_memory(
    redis: Redis,
    *,
    tenant_id: UUID,
    user_id: UUID,
    conversation_id: UUID | None = None,
) -> None:
    """Apaga histórico/memória do comando e o cofre PII do usuário."""
    if conversation_id is not None:
        await redis.delete(
            _history_key(tenant_id, user_id, conversation_id),
            _history_summary_key(tenant_id, user_id, conversation_id),
            _memory_key(tenant_id, user_id, conversation_id),
        )
    else:
        pattern = tenant_key(tenant_id, "ai", "command", str(user_id), "*")
        keys: list[str] = []
        async for key in redis.scan_iter(match=pattern):
            keys.append(str(key))
        if keys:
            await redis.delete(*keys)
    await PiiVault.clear_session(
        redis,
        tenant_id=tenant_id,
        scope="command",
        session_id=str(user_id),
    )


async def _persist_vault(vault: PiiVault | None) -> None:
    if vault is None or not vault.has_entries:
        return
    try:
        await vault.save()
    except Exception:
        logger.warning(
            "SORA IA: falha ao persistir cofre PII do comando (tenant_id=%s)",
            vault.tenant_id,
        )


async def _load_memory(
    redis: Redis,
    *,
    tenant_id: UUID,
    user_id: UUID,
    conversation_id: UUID,
) -> dict[str, Any]:
    raw = await redis.get(_memory_key(tenant_id, user_id, conversation_id))
    if not raw:
        return {}
    try:
        value = json.loads(raw.decode("utf-8") if isinstance(raw, bytes) else raw)
    except (TypeError, ValueError):
        return {}
    return value if isinstance(value, dict) else {}


async def _save_memory(
    redis: Redis,
    *,
    tenant_id: UUID,
    user_id: UUID,
    conversation_id: UUID,
    memory: dict[str, Any],
) -> None:
    await redis.set(
        _memory_key(tenant_id, user_id, conversation_id),
        json.dumps(memory, ensure_ascii=False),
        ex=settings.ai_command_history_ttl_seconds,
    )


async def _remember_options(
    redis: Redis,
    *,
    tenant_id: UUID,
    user_id: UUID,
    conversation_id: UUID,
    memory: dict[str, Any],
    messages_json: bytes,
    history_length: int,
    vault: PiiVault | None = None,
) -> None:
    options = _options_from_messages_json(
        messages_json,
        start_index=history_length,
    )
    if options:
        memory["options"] = {
            str(number): (
                vault.redact_text(text) if vault is not None else text
            )
            for number, text in options.items()
        }
    else:
        memory.pop("options", None)
    await _save_memory(
        redis,
        tenant_id=tenant_id,
        user_id=user_id,
        conversation_id=conversation_id,
        memory=memory,
    )


def _is_user_turn(message: ModelMessage) -> bool:
    return isinstance(message, ModelRequest) and any(
        isinstance(part, UserPromptPart) for part in message.parts
    )


def _trim_history(messages: list[ModelMessage]) -> list[ModelMessage]:
    """Mantém as últimas mensagens começando em um turno do usuário."""
    limit = max(
        2,
        min(
            settings.ai_command_history_max_messages,
            settings.ai_command_history_recent_messages,
        ),
    )
    if len(messages) <= limit:
        return messages
    start = len(messages) - limit
    while start < len(messages) and not _is_user_turn(messages[start]):
        start += 1
    if start >= len(messages):
        return messages[-limit:]
    return messages[start:]


def _text_from_message(message: ModelMessage) -> tuple[str, str] | None:
    if isinstance(message, ModelRequest):
        for part in message.parts:
            if isinstance(part, UserPromptPart) and isinstance(part.content, str):
                text = part.content.strip()
                if "Pedido:" in text:
                    text = text.split("Pedido:", 1)[1].strip()
                if text:
                    return "Usuário", text
        return None
    if isinstance(message, ModelResponse):
        texts = [
            part.content.strip()
            for part in message.parts
            if isinstance(part, TextPart) and isinstance(part.content, str)
        ]
        text = " ".join(item for item in texts if item)
        if text:
            return "SORA", text
    return None


def _summarize_messages(
    messages: list[ModelMessage],
    max_chars: int,
) -> str:
    lines: list[str] = []
    for message in messages:
        item = _text_from_message(message)
        if item is None:
            continue
        role, text = item
        compact = " ".join(text.split())
        if len(compact) > 240:
            compact = compact[:237].rstrip() + "..."
        lines.append(f"{role}: {compact}")
    selected: list[str] = []
    used = 0
    for line in reversed(lines):
        extra = len(line) + (1 if selected else 0)
        if used + extra > max_chars:
            break
        selected.append(line)
        used += extra
    return "\n".join(reversed(selected)).strip()


_PHONE_RE = re.compile(r"(?:\+?55\s*)?\(?\d{2}\)?\s*9?\d{4}[-.\s]?\d{4}")
_OPTION_LINE_RE = re.compile(
    r"^\s*(?:[-*]\s*)?(?:\*\*|__)?\s*(?:op[çc][ãa]o\s*)?"
    r"(\d{1,2})\s*(?:\*\*|__)?\s*[-\u2013.)]\s*(.+?)\s*$",
    re.MULTILINE | re.IGNORECASE,
)
_ORDINAL_OPTIONS = {
    "primeira": 1,
    "primeiro": 1,
    "segunda": 2,
    "segundo": 2,
    "terceira": 3,
    "terceiro": 3,
    "quarta": 4,
    "quarto": 4,
    "quinta": 5,
    "quinto": 5,
    "sexta": 6,
    "sexto": 6,
    "setima": 7,
    "setimo": 7,
    "oitava": 8,
    "oitavo": 8,
    "nona": 9,
    "nono": 9,
    "decima": 10,
    "decimo": 10,
}


def _normalize_choice(text: str) -> str:
    normalized = unicodedata.normalize("NFKD", text)
    return "".join(char for char in normalized if not unicodedata.combining(char)).lower()


def _option_choice_number(text: str) -> int | None:
    """Reconhece respostas curtas de escolha: "1", "opção 1", "a primeira"."""
    normalized = _normalize_choice(text).strip(" .!?")
    verb = r"(?:eu\s+)?(?:escolho|quero|prefiro|vou\s+de|pode\s+ser)\s+"
    ordinal = (
        r"(primeira|primeiro|segunda|segundo|terceira|terceiro|quarta|"
        r"quarto|quinta|quinto|sexta|sexto|setima|setimo|oitava|oitavo|"
        r"nona|nono|decima|decimo)"
    )
    numeric_patterns = (
        verb + r"(?:(?:a|o)\s+)?(?:opcao\s*)?(\d{1,2})",
        r"(?:(?:a|o)\s+)?(?:opcao\s*)?(\d{1,2})",
    )
    for pattern in numeric_patterns:
        match = re.fullmatch(pattern, normalized)
        if match:
            return int(match.group(1))
    ordinal_patterns = (
        verb + r"(?:(?:a|o)\s+)?" + ordinal,
        r"(?:(?:a|o)\s+)?" + ordinal,
    )
    for pattern in ordinal_patterns:
        match = re.fullmatch(pattern, normalized)
        if match:
            return _ORDINAL_OPTIONS[match.group(1)]
    return None


def _message_texts(message: ModelMessage) -> list[str]:
    """Textos úteis de uma mensagem (resposta e retorno de ferramenta)."""
    texts: list[str] = []
    if isinstance(message, ModelResponse):
        for response_part in message.parts:
            if isinstance(response_part, TextPart) and isinstance(
                response_part.content, str
            ):
                texts.append(response_part.content)
    elif isinstance(message, ModelRequest):
        for request_part in message.parts:
            if isinstance(request_part, ToolReturnPart) and isinstance(
                request_part.content, str
            ):
                texts.append(request_part.content)
    return texts


def _clean_option_text(value: str) -> str:
    cleaned = value.replace("**", "").replace("__", "").strip()
    return cleaned.lstrip("-\u2013.)*_` ")


def _extract_last_options(messages: list[ModelMessage] | None) -> dict[int, str]:
    """Recupera a última lista numerada mostrada na conversa."""
    if not messages:
        return {}
    for message in reversed(messages):
        for text in reversed(_message_texts(message)):
            normalized = re.sub(
                r"(\d{1,2})\ufe0f?\u20e3\s*",
                lambda match: f"{match.group(1)} - ",
                text,
            )
            options: dict[int, str] = {}
            for match in _OPTION_LINE_RE.finditer(normalized):
                number = int(match.group(1))
                if 1 <= number <= 20:
                    options[number] = _clean_option_text(match.group(2))
            if options:
                return options
    return {}


def _user_texts(messages: list[ModelMessage] | None) -> list[str]:
    texts: list[str] = []
    for message in messages or []:
        if not isinstance(message, ModelRequest):
            continue
        for part in message.parts:
            if isinstance(part, UserPromptPart) and isinstance(part.content, str):
                content = part.content.strip()
                if "Pedido:" in content:
                    content = content.split("Pedido:", 1)[1].strip()
                if content:
                    texts.append(content)
    return texts


def _known_phones(
    messages: list[ModelMessage] | None,
    current_text: str,
) -> list[str]:
    phones: list[str] = []
    for text in [*_user_texts(messages), current_text]:
        for match in _PHONE_RE.finditer(text):
            digits = re.sub(r"\D", "", match.group(0))
            if digits.startswith("55") and len(digits) > 11:
                digits = digits[2:]
            if 10 <= len(digits) <= 11 and digits not in phones:
                phones.append(digits)
    return phones


def _resolve_option_choice(
    text: str,
    history: list[ModelMessage] | None,
    stored_options: dict[int, str] | None = None,
) -> str:
    """Converte "opção 1" no texto real da opção para o modelo não se perder."""
    choice = _option_choice_number(text)
    if choice is None:
        return text
    options = stored_options or _extract_last_options(history)
    option = options.get(choice)
    if not option:
        return text
    return (
        f"SELEÇÃO DE OPÇÃO: o usuário escolheu a opção {choice} da última "
        f"lista. Use exatamente este valor no próximo passo e não peça a "
        f"escolha novamente: {option}"
    )


def _options_from_messages_json(
    messages_json: bytes,
    *,
    start_index: int = 0,
) -> dict[int, str]:
    try:
        messages = ModelMessagesTypeAdapter.validate_json(messages_json)
    except ValueError:
        return {}
    return _extract_last_options(messages[start_index:])


async def _load_history(
    redis: Redis,
    *,
    tenant_id: UUID,
    user_id: UUID,
    conversation_id: UUID,
) -> list[ModelMessage] | None:
    raw = await redis.get(_history_key(tenant_id, user_id, conversation_id))
    if not raw:
        return None
    try:
        return ModelMessagesTypeAdapter.validate_json(raw)
    except ValueError:
        return None


async def _load_history_summary(
    redis: Redis,
    *,
    tenant_id: UUID,
    user_id: UUID,
    conversation_id: UUID,
) -> str | None:
    raw = await redis.get(_history_summary_key(tenant_id, user_id, conversation_id))
    if not raw:
        return None
    text = raw.decode("utf-8") if isinstance(raw, bytes) else str(raw)
    return text.strip() or None


async def _save_history(
    redis: Redis,
    *,
    tenant_id: UUID,
    user_id: UUID,
    conversation_id: UUID,
    messages_json: bytes,
    vault: PiiVault | None = None,
) -> None:
    try:
        messages = ModelMessagesTypeAdapter.validate_json(messages_json)
        safe_messages = sanitize_message_history(messages, vault)
        if safe_messages is None:
            return
        trimmed = _trim_history(safe_messages)
        older_count = len(safe_messages) - len(trimmed)
        if older_count > 0:
            new_summary = _summarize_messages(
                safe_messages[:older_count],
                settings.ai_command_history_summary_max_chars,
            )
            if new_summary and vault is not None:
                new_summary = vault.redact_text(new_summary)
            if new_summary:
                previous = await _load_history_summary(
                    redis,
                    tenant_id=tenant_id,
                    user_id=user_id,
                    conversation_id=conversation_id,
                )
                if previous and vault is not None:
                    previous = vault.redact_text(previous)
                combined = f"{previous}\n{new_summary}".strip() if previous else new_summary
                if vault is not None:
                    combined = vault.redact_text(combined)
                combined = combined[-settings.ai_command_history_summary_max_chars :].lstrip()
                await redis.set(
                    _history_summary_key(
                        tenant_id,
                        user_id,
                        conversation_id,
                    ),
                    combined,
                    ex=settings.ai_command_history_ttl_seconds,
                )
        await redis.set(
            _history_key(tenant_id, user_id, conversation_id),
            ModelMessagesTypeAdapter.dump_json(trimmed),
            ex=settings.ai_command_history_ttl_seconds,
        )
    except Exception:
        logger.exception(
            "Falha ao salvar histórico da SORA IA (tenant_id=%s)",
            tenant_id,
        )


async def _fallback_chat_model(
    tenant_settings: TenantSettings,
    *,
    exclude: str | None = None,
    explicit: str | None = None,
) -> str | None:
    """Escolhe o secundário configurado ou um modelo disponível no provedor."""
    explicit = explicit.strip() if explicit else None
    try:
        models = await list_chat_models(tenant_settings)
    except ChatProviderError:
        # Sem catálogo (por exemplo, limite de rede), confia no secundário
        # configurado explicitamente.
        return explicit if explicit and explicit != exclude else None
    chat_models = [
        item for item in models if "whisper" not in item.lower() and "tts" not in item.lower()
    ]
    if explicit and explicit != exclude and explicit in chat_models:
        return explicit
    for preferred in preferred_chat_models(tenant_settings.ai_provider):
        if preferred != exclude and preferred in chat_models:
            return preferred
    return next(
        (item for item in chat_models if item != exclude),
        None,
    )


def _rate_limit_wait(exc: Exception) -> str:
    match = re.search(
        r"Please try again in ([0-9hms.]+)",
        str(exc),
        re.IGNORECASE,
    )
    wait = match.group(1).rstrip(".") if match else None
    return f"Tente novamente em {wait}." if wait else "Tente novamente em alguns minutos."


def _rate_limit_message(model: str, exc: Exception) -> str:
    return (
        "O limite diário de tokens do provedor de IA foi atingido para o "
        f"modelo “{model}”. {_rate_limit_wait(exc)} Você também pode trocar "
        "o modelo em Configurações → Agente SORA IA."
    )


def _normalize_text(value: str) -> str:
    decomposed = unicodedata.normalize("NFKD", value)
    return "".join(char for char in decomposed if not unicodedata.combining(char)).lower().strip()


def _extract_day(deps: AgentDeps, text: str) -> str | None:
    today = deps.today
    if "depois de amanha" in text:
        return (today + timedelta(days=2)).isoformat()
    if "amanha" in text:
        return (today + timedelta(days=1)).isoformat()
    if "hoje" in text:
        return today.isoformat()
    match = re.search(r"\b(\d{4}-\d{2}-\d{2})\b", text)
    if match:
        return match.group(1)
    match = re.search(r"\b(\d{1,2})/(\d{1,2})(?:/(\d{4}))?\b", text)
    if match:
        day = int(match.group(1))
        month = int(match.group(2))
        year = int(match.group(3)) if match.group(3) else today.year
        try:
            return date(year, month, day).isoformat()
        except ValueError:
            return None
    return None


_MONTH_NAMES = {
    "janeiro": 1,
    "fevereiro": 2,
    "marco": 3,
    "abril": 4,
    "maio": 5,
    "junho": 6,
    "julho": 7,
    "agosto": 8,
    "setembro": 9,
    "outubro": 10,
    "novembro": 11,
    "dezembro": 12,
}


def _month_bounds(year: int, month: int) -> tuple[date, date]:
    start = date(year, month, 1)
    end = (
        date(year, 12, 31)
        if month == 12
        else date(year, month + 1, 1) - timedelta(days=1)
    )
    return start, end


def _parse_date_token(token: str, today: date) -> date | None:
    raw = token.strip()
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", raw):
        try:
            return date.fromisoformat(raw)
        except ValueError:
            return None
    match = re.fullmatch(r"(\d{1,2})/(\d{1,2})(?:/(\d{2,4}))?", raw)
    if not match:
        return None
    day = int(match.group(1))
    month = int(match.group(2))
    year_text = match.group(3)
    year = int(year_text) if year_text else today.year
    if year < 100:
        year += 2000
    try:
        return date(year, month, day)
    except ValueError:
        return None


def _extract_period(today: date, text: str) -> tuple[date, date] | None:
    """Interpreta períodos comuns: este mês, mês passado, semana, datas."""
    normalized = _normalize_text(text)
    if any(
        token in normalized
        for token in ("mes passado", "ultimo mes", "mes anterior")
    ):
        previous_end = today.replace(day=1) - timedelta(days=1)
        return previous_end.replace(day=1), previous_end
    if any(
        token in normalized
        for token in ("este mes", "esse mes", "mes atual", "neste mes", "no mes")
    ):
        return today.replace(day=1), today
    if any(
        token in normalized
        for token in ("semana passada", "ultima semana")
    ):
        this_monday = today - timedelta(days=today.weekday())
        previous_end = this_monday - timedelta(days=1)
        return previous_end - timedelta(days=6), previous_end
    if any(
        token in normalized
        for token in ("esta semana", "essa semana", "semana atual")
    ):
        return today - timedelta(days=today.weekday()), today
    if any(
        token in normalized
        for token in ("ano passado", "ultimo ano", "ano anterior")
    ):
        return date(today.year - 1, 1, 1), date(today.year - 1, 12, 31)
    if any(
        token in normalized
        for token in ("este ano", "esse ano", "ano atual", "neste ano")
    ):
        return date(today.year, 1, 1), today
    if "hoje" in normalized:
        return today, today
    if "ontem" in normalized:
        yesterday = today - timedelta(days=1)
        return yesterday, yesterday

    tokens = re.findall(
        r"\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}/\d{1,2}(?:/\d{2,4})?)\b",
        normalized,
    )
    parsed = [
        value
        for token in tokens
        if (value := _parse_date_token(token, today)) is not None
    ]
    if len(parsed) >= 2:
        return min(parsed), max(parsed)
    if len(parsed) == 1:
        return parsed[0], parsed[0]

    for name, month in _MONTH_NAMES.items():
        if not re.search(rf"\b{name}\b", normalized):
            continue
        year_match = re.search(
            rf"\b{name}\s+(?:de\s+)?(\d{{4}})\b",
            normalized,
        )
        year = int(year_match.group(1)) if year_match else today.year
        if year_match is None and month > today.month:
            year -= 1
        return _month_bounds(year, month)
    return None


_REASONING_MARKERS = (
    "soma",
    "somar",
    "somando",
    "valor",
    "valores",
    "preco",
    "precos",
    "custo",
    "media",
    "ticket",
    "diferenca",
    "comparar",
    "estimad",
    "previst",
    "motivo",
    "por que",
    "porque",
    "como funciona",
    "como faco",
    "como fica",
    "preciso",
    "clicar",
    "botao",
    "confirmar",
    "confirmacao",
    "rascunho",
    "explica",
    "explique",
    "significa",
    "duvida",
    "ajuda",
    "entender",
    "entendi",
    "quanto da",
    "quanto vai",
    "quanto vou",
    "quanto soma",
    "qual a soma",
    "qual o valor",
    "agende",
    "agendar",
    "marque",
    "marcar",
    "encaixe",
    "encaixar",
    "reagende",
    "reagendar",
    "remarque",
    "remarcar",
    "cancele",
    "cancelar",
    "desmarque",
    "desmarcar",
    "se eu",
    "e se",
    "porem",
    "alem disso",
    "apenas",
    "somente",
    "exceto",
    "aguardando sinal",
    "pendente",
)


def _requires_agent_reasoning(normalized: str) -> bool:
    """Identifica perguntas analíticas, explicativas ou compostas para o LLM."""
    words = normalized.split()
    if len(words) > 10:
        return True
    return any(marker in normalized for marker in _REASONING_MARKERS)


async def _try_fast_command(
    deps: AgentDeps,
    text: str,
) -> str | None:
    """Responde perguntas básicas sem chamar o LLM (baixa latência)."""
    normalized = _normalize_text(text)
    if _requires_agent_reasoning(normalized):
        return None
    day = _extract_day(deps, normalized) or deps.today.isoformat()
    ctx = cast(Any, SimpleNamespace(deps=deps))

    free_slots = (
        "horario livre" in normalized
        or "horarios livres" in normalized
        or "agenda livre" in normalized
    )
    self_scope = any(
        token in normalized for token in ("para mim", "minha", "meus", "estou livre", "agenda")
    )
    if free_slots and self_scope:
        return await consultar_meus_horarios_livres(ctx, data=day)

    if any(
        token in normalized
        for token in (
            "minha agenda",
            "agenda de hoje",
            "agenda hoje",
            "agenda de amanha",
            "agenda amanha",
            "qual a agenda",
            "qual minha agenda",
            "meus compromissos",
            "o que tenho hoje",
            "o que tenho amanha",
            "meus agendamentos",
        )
    ) or bool(
        re.search(
            r"^(?:qual\s+(?:e\s+)?a\s+|ver\s+(?:a\s+)?|mostr(?:e|ar)\s+(?:a\s+)?)?agenda\b",
            normalized,
        )
        and "livre" not in normalized
    ):
        return await consultar_agenda(ctx, data=day)

    if any(
        token in normalized
        for token in (
            "resumo do dia",
            "resumo de hoje",
            "como esta o dia",
            "fechamento do dia",
        )
    ):
        return await resumo_do_dia(ctx, data=day)

    if any(token in normalized for token in ("aniversariante", "aniversariantes")):
        return await contar_aniversariantes(ctx, data=day)

    if (
        (
            "relatorio" in normalized
            and ("atendimento" in normalized or "atendimentos" in normalized)
        )
        or "quantos atendimentos" in normalized
        or "total de atendimentos" in normalized
    ):
        return await relatorio_atendimentos(
            ctx,
            data_inicio=day,
            data_fim=day,
        )

    if (
        "quais atendimentos" in normalized
        or "atendimentos de hoje" in normalized
        or "atendimentos de amanha" in normalized
    ):
        return await consultar_agenda(ctx, data=day)

    if "comissao" in normalized or "comissoes" in normalized:
        period = _extract_period(deps.today, normalized)
        start, end = period or (deps.today, deps.today)
        team_scope = any(
            token in normalized
            for token in (
                "equipe",
                "ranking",
                "profissionais",
                "colaboradores",
                "todos",
                "cada",
            )
        )
        personal_scope = any(
            token in normalized
            for token in (
                "minha",
                "meu",
                "tenho",
                "receber",
                "recebi",
                "propria",
                "proprias",
            )
        )
        if team_scope and not personal_scope:
            return await ranking_comissoes(
                ctx,
                data_inicio=start.isoformat(),
                data_fim=end.isoformat(),
            )
        return await consultar_minha_comissao(
            ctx,
            data_inicio=start.isoformat(),
            data_fim=end.isoformat(),
        )

    if (
        ("caixa" in normalized and "fluxo de caixa" not in normalized)
        or "quanto entrou" in normalized
        or "quanto saiu" in normalized
    ):
        return await consultar_caixa(
            ctx,
            data_inicio=day,
            data_fim=day,
        )

    if any(
        token in normalized
        for token in (
            "resumo financeiro",
            "fluxo de caixa",
            "faturamento",
            "faturei",
            "lucro",
        )
    ) or re.search(r"\bdre\b", normalized):
        return await resumo_financeiro(ctx)

    if any(
        token in normalized
        for token in (
            "quais servicos",
            "servicos disponiveis",
            "catalogo",
            "o que voces oferecem",
            "lista de servicos",
        )
    ):
        return await listar_servicos(ctx)

    if any(
        token in normalized
        for token in (
            "quais profissionais",
            "profissionais disponiveis",
            "equipe",
        )
    ) or re.search(r"\bquem atende\b[?!.\s]*$", normalized):
        return await listar_profissionais(ctx)

    return None


def _fast_history(
    text: str,
    reply: str,
    history: list[ModelMessage] | None = None,
) -> bytes:
    messages = list(history or [])
    messages.extend(
        [
            ModelRequest(parts=[UserPromptPart(content=text)]),
            ModelResponse(parts=[TextPart(content=reply)]),
        ]
    )
    return ModelMessagesTypeAdapter.dump_json(messages)


async def run_command(
    session: AsyncSession,
    redis: Redis,
    *,
    principal: Principal,
    text: str,
    conversation_id: UUID | None = None,
) -> tuple[str, list[DraftAction], UUID]:
    """Executa o agente autenticado e devolve resposta, rascunhos e conversa."""
    tenant = await session.get(Tenant, principal.tenant_id)
    tenant_settings = await session.get(TenantSettings, principal.tenant_id)
    if tenant is None:
        raise AiCommandUnavailableError("Clínica não encontrada.")
    if tenant_settings is None:
        raise AiCommandUnavailableError(
            "A SORA IA ainda não foi configurada. Configure um provedor de IA "
            "em Configurações > Agente."
        )
    if tenant_settings.ai_provider not in supported_chat_providers():
        raise AiCommandUnavailableError(
            "A SORA IA está em modo determinístico. Configure um provedor de IA "
            "em Configurações > Agente."
        )
    if not tenant_settings.ai_api_key_encrypted:
        raise AiCommandUnavailableError(
            "Cadastre a chave do provedor de IA para usar os comandos da SORA IA."
        )

    conversation_id = conversation_id or uuid4()
    vault: PiiVault | None = None
    if settings.ai_privacy_enabled:
        vault = await PiiVault.load(
            redis,
            tenant_id=principal.tenant_id,
            scope="command",
            session_id=str(principal.user_id),
        )
        try:
            users = list(
                (
                    await session.scalars(
                        select(User).where(User.is_active)
                    )
                ).all()
            )
        except Exception:
            users = []
            logger.warning(
                "SORA IA: não foi possível pré-registrar usuários no cofre PII "
                "(tenant_id=%s)",
                principal.tenant_id,
            )
        if not any(user.id == principal.user_id for user in users):
            current_user = await session.get(User, principal.user_id)
            if current_user is not None:
                users.append(current_user)
        for user in users:
            register_user_entities(
                vault,
                user,
                professional=user.role == UserRole.COLLABORATOR,
            )

    deps = AgentDeps(
        session=session,
        redis=redis,
        principal=principal,
        tenant=tenant,
        tenant_settings=tenant_settings,
        today=datetime.now(ZoneInfo(settings.default_tenant_timezone)).date(),
        pii_vault=vault,
    )
    raw_history = await _load_history(
        redis,
        tenant_id=principal.tenant_id,
        user_id=principal.user_id,
        conversation_id=conversation_id,
    )
    history = sanitize_message_history(raw_history, vault)
    history_summary = await _load_history_summary(
        redis,
        tenant_id=principal.tenant_id,
        user_id=principal.user_id,
        conversation_id=conversation_id,
    )
    if vault is not None and history_summary:
        history_summary = vault.redact_text(history_summary)
    memory = await _load_memory(
        redis,
        tenant_id=principal.tenant_id,
        user_id=principal.user_id,
        conversation_id=conversation_id,
    )
    stored_options_raw = memory.get("options")
    stored_options: dict[int, str] = {}
    if isinstance(stored_options_raw, dict):
        for key, value in stored_options_raw.items():
            try:
                number = int(key)
            except (TypeError, ValueError):
                continue
            if isinstance(value, str) and value:
                stored_options[number] = (
                    vault.redact_text(value) if vault is not None else value
                )
    text = _resolve_option_choice(text, history, stored_options)
    stored = memory.get("phones")
    stored_phones = (
        [phone for phone in stored if isinstance(phone, str)]
        if isinstance(stored, list)
        else []
    )
    if vault is not None:
        candidate_phones: list[str] = []
        for item in [*stored_phones, *_known_phones(raw_history, text)]:
            if item.startswith("<<") and item.endswith(">>"):
                token: str | None = item
            else:
                token = vault.register_known(item, PiiEntityType.PHONE)
            if token and token not in candidate_phones:
                candidate_phones.append(token)
        phones = candidate_phones
    else:
        phones = list(
            dict.fromkeys([*stored_phones, *_known_phones(raw_history, text)])
        )
    if phones != stored_phones:
        memory["phones"] = phones
        await _save_memory(
            redis,
            tenant_id=principal.tenant_id,
            user_id=principal.user_id,
            conversation_id=conversation_id,
            memory=memory,
        )
    known_data = (
        "Dados já informados pelo usuário (não peça novamente):\n"
        + "\n".join(f"- Telefone: {phone}" for phone in phones)
        if phones
        else None
    )
    try:
        fast_reply = await _try_fast_command(deps, text)
    except Exception:
        logger.exception(
            "Falha no fast-path da SORA IA (tenant_id=%s)",
            principal.tenant_id,
        )
        fast_reply = None
    if fast_reply is not None:
        history_text = vault.redact_text(text) if vault is not None else text
        history_reply = (
            vault.redact_text(fast_reply) if vault is not None else fast_reply
        )
        await _save_history(
            redis,
            tenant_id=principal.tenant_id,
            user_id=principal.user_id,
            conversation_id=conversation_id,
            messages_json=_fast_history(history_text, history_reply, history),
            vault=vault,
        )
        await _persist_vault(vault)
        if "options" in memory:
            memory.pop("options", None)
            await _save_memory(
                redis,
                tenant_id=principal.tenant_id,
                user_id=principal.user_id,
                conversation_id=conversation_id,
                memory=memory,
            )
        return fast_reply, [], conversation_id

    try:
        reply, drafts, messages_json = await run_command_agent(
            deps=deps,
            text=text,
            message_history=history,
            history_summary=history_summary,
            known_data=known_data,
        )
    except ValueError as exc:
        raise AiCommandUnavailableError(str(exc)) from exc
    except ModelNotFoundError as exc:
        previous = tenant_settings.ai_model
        fallback = await _fallback_chat_model(
            tenant_settings,
            explicit=tenant_settings.ai_fallback_model,
        )
        if fallback is not None:
            tenant_settings.ai_model = fallback
            deps.tenant_settings = tenant_settings
            try:
                reply, drafts, messages_json = await run_command_agent(
                    deps=deps,
                    text=text,
                    message_history=history,
                    history_summary=history_summary,
                    known_data=known_data,
                )
            except Exception as retry_exc:
                tenant_settings.ai_model = previous
                logger.exception(
                    "Fallback de modelo da SORA IA falhou (tenant_id=%s, anterior=%s, fallback=%s)",
                    principal.tenant_id,
                    previous,
                    fallback,
                )
                raise AiCommandUnavailableError(
                    f"O modelo “{previous}” não está disponível e o fallback "
                    f"“{fallback}” também falhou. Ajuste o modelo em "
                    "Configurações → Agente SORA IA."
                ) from retry_exc

            try:
                await session.commit()
                await set_tenant_context(session, principal.tenant_id)
            except Exception:
                logger.exception(
                    "Falha ao persistir o modelo fallback (tenant_id=%s)",
                    principal.tenant_id,
                )
                await session.rollback()
                await set_tenant_context(session, principal.tenant_id)

            note = (
                f"\n\n⚠️ O modelo anterior ({previous}) não estava disponível "
                f"no provedor de IA; passei a usar {fallback}. Você pode "
                "ajustar em Configurações → Agente SORA IA."
            )
            await _save_history(
                redis,
                tenant_id=principal.tenant_id,
                user_id=principal.user_id,
                conversation_id=conversation_id,
                messages_json=messages_json,
                vault=vault,
            )
            await _remember_options(
                redis,
                tenant_id=principal.tenant_id,
                user_id=principal.user_id,
                conversation_id=conversation_id,
                memory=memory,
                messages_json=messages_json,
                history_length=len(history or []),
                vault=vault,
            )
            await _persist_vault(vault)
            return f"{reply}{note}", drafts, conversation_id

        raise AiCommandUnavailableError(
            f"O modelo “{previous}” não está disponível no provedor de IA. "
            "Abra Configurações → Agente SORA IA, clique em “Atualizar "
            "modelos” e selecione um modelo da lista."
        ) from exc
    except ModelRateLimitError as exc:
        previous = tenant_settings.ai_model
        fallback = await _fallback_chat_model(
            tenant_settings,
            exclude=previous,
            explicit=tenant_settings.ai_fallback_model,
        )
        if fallback is not None:
            drafts_before = list(deps.drafts)
            tenant_settings.ai_model = fallback
            deps.tenant_settings = tenant_settings
            deps.drafts[:] = drafts_before
            try:
                reply, drafts, messages_json = await run_command_agent(
                    deps=deps,
                    text=text,
                    message_history=history,
                    history_summary=history_summary,
                    known_data=known_data,
                )
            except ModelRateLimitError as retry_exc:
                tenant_settings.ai_model = previous
                deps.tenant_settings = tenant_settings
                raise AiCommandRateLimitError(
                    _rate_limit_message(fallback, retry_exc)
                ) from retry_exc
            except Exception as retry_exc:
                tenant_settings.ai_model = previous
                deps.tenant_settings = tenant_settings
                logger.exception(
                    "Fallback temporário da SORA IA falhou "
                    "(tenant_id=%s, anterior=%s, fallback=%s)",
                    principal.tenant_id,
                    previous,
                    fallback,
                )
                raise AiCommandExecutionError(
                    "O modelo anterior atingiu o limite de uso e o fallback "
                    "também não conseguiu responder. Tente novamente em "
                    "alguns minutos."
                ) from retry_exc
            finally:
                tenant_settings.ai_model = previous
                deps.tenant_settings = tenant_settings

            note = (
                f"\n\n⚠️ O modelo anterior ({previous}) atingiu o limite "
                f"diário do provedor. {_rate_limit_wait(exc)} Usei {fallback} "
                f"temporariamente; o modelo salvo continua {previous}."
            )
            await _save_history(
                redis,
                tenant_id=principal.tenant_id,
                user_id=principal.user_id,
                conversation_id=conversation_id,
                messages_json=messages_json,
                vault=vault,
            )
            await _remember_options(
                redis,
                tenant_id=principal.tenant_id,
                user_id=principal.user_id,
                conversation_id=conversation_id,
                memory=memory,
                messages_json=messages_json,
                history_length=len(history or []),
                vault=vault,
            )
            await _persist_vault(vault)
            return f"{reply}{note}", drafts, conversation_id

        raise AiCommandRateLimitError(_rate_limit_message(previous, exc)) from exc
    except RunTimedOut as exc:
        raise AiCommandExecutionError(
            "A consulta demorou mais que o esperado. Tente novamente ou seja "
            "mais específico no pedido."
        ) from exc
    except UsageLimitExceeded as exc:
        raise AiCommandExecutionError(
            "Não consegui concluir o comando em poucos passos. Tente ser mais "
            "específico (cliente, serviço e horário)."
        ) from exc
    except (ModelRequestRejectedError, ModelEmptyResponseError, ToolRetryError) as exc:
        logger.warning(
            "SORA IA: resposta inválida do modelo após retry (%s, tenant_id=%s)",
            type(exc).__name__,
            principal.tenant_id,
        )
        raise AiCommandExecutionError(
            "O modelo não conseguiu concluir esta resposta. Tente reformular "
            "o pedido com cliente, serviço e horário."
        ) from exc
    except Exception as exc:
        logger.exception(
            "Falha ao executar comando da SORA IA (tenant_id=%s)",
            principal.tenant_id,
        )
        detail = str(exc).lower()
        if any(token in detail for token in ("tool", "argument", "validation", "schema")):
            raise AiCommandExecutionError(
                "Não consegui interpretar o comando. Tente informar o cliente, "
                "o serviço e o horário."
            ) from exc
        raise AiCommandExecutionError(
            "Não foi possível concluir o comando agora. Tente novamente."
        ) from exc

    await _save_history(
        redis,
        tenant_id=principal.tenant_id,
        user_id=principal.user_id,
        conversation_id=conversation_id,
        messages_json=messages_json,
        vault=vault,
    )
    await _remember_options(
        redis,
        tenant_id=principal.tenant_id,
        user_id=principal.user_id,
        conversation_id=conversation_id,
        memory=memory,
        messages_json=messages_json,
        history_length=len(history or []),
        vault=vault,
    )
    await _persist_vault(vault)
    return reply, drafts, conversation_id


def _friendly_execution_error(exc: Exception) -> str:
    if isinstance(exc, ForbiddenAgendaError):
        return "Você não tem permissão para executar esta ação."
    if isinstance(exc, (AgendaBusyError, SlotUnavailableError)):
        return "Horário indisponível. Escolha outro horário."
    if isinstance(exc, QuotaUnavailableError):
        return "Cota do plano indisponível para este serviço."
    if isinstance(exc, InvalidAppointmentError):
        return str(exc)
    return "Não foi possível concluir a ação."


async def confirm_draft(
    session: AsyncSession,
    redis: Redis,
    *,
    principal: Principal,
    draft_id: UUID,
) -> Appointment | FinancialEntryResponse:
    """Executa um rascunho previamente criado pelo agente."""
    draft = await load_draft(
        redis,
        tenant_id=principal.tenant_id,
        draft_id=draft_id,
    )
    if draft is None:
        raise AiCommandDraftNotFoundError(
            "Este rascunho expirou ou não existe. Peça a ação novamente."
        )
    if draft.user_id != principal.user_id:
        raise AiCommandDraftForbiddenError("Este rascunho foi criado por outro usuário.")

    lock_key = tenant_key(
        principal.tenant_id,
        "ai",
        "draft",
        str(draft_id),
        "confirm",
    )
    acquired = await redis.set(
        lock_key,
        str(principal.user_id),
        nx=True,
        ex=30,
    )
    if not acquired:
        raise AiCommandExecutionError(
            "Este rascunho já está sendo confirmado. Aguarde a conclusão."
        )

    result: Appointment | FinancialEntryResponse
    try:
        try:
            if draft.kind == DraftKind.SCHEDULE:
                client_id_raw = draft.payload.get("client_id")
                if client_id_raw:
                    client_id = UUID(client_id_raw)
                else:
                    client_name = (draft.payload.get("client_name") or "").strip()
                    client_phone = (draft.payload.get("client_phone") or "").strip()
                    digits = re.sub(r"\D", "", client_phone)
                    if len(client_name) < 2 or len(digits) < 10:
                        raise AiCommandExecutionError(
                            "Rascunho sem cliente válido. Informe nome e telefone."
                        )
                    existing = await session.scalar(
                        select(Client).where(Client.phone.like(f"%{digits[-8:]}%")).limit(1)
                    )
                    if existing is not None:
                        client_id = existing.id
                    else:
                        new_client = Client(
                            tenant_id=principal.tenant_id,
                            full_name=client_name,
                            phone=digits,
                            score=100,
                            is_blocked=False,
                        )
                        session.add(new_client)
                        await session.flush()
                        client_id = new_client.id

                result = await create_appointment(
                    session,
                    redis,
                    principal=principal,
                    client_id=client_id,
                    service_id=UUID(draft.payload["service_id"]),
                    collaborator_id=UUID(draft.payload["collaborator_id"]),
                    starts_at=datetime.fromisoformat(draft.payload["starts_at"]),
                    notes=draft.payload.get("notes") or None,
                )
            elif draft.kind == DraftKind.RESCHEDULE:
                current = await get_appointment(
                    session,
                    principal=principal,
                    appointment_id=UUID(draft.payload["appointment_id"]),
                )
                if current is None:
                    raise AiCommandExecutionError(
                        "Agendamento não encontrado ou fora do seu escopo."
                    )
                changes: dict[str, object] = {
                    "starts_at": datetime.fromisoformat(draft.payload["starts_at"]),
                }
                # COLLABORATOR só mantém a própria agenda; enviar collaborator_id
                # seria rejeitado pelo serviço interno.
                if principal.role != UserRole.COLLABORATOR:
                    changes["collaborator_id"] = UUID(draft.payload["collaborator_id"])
                result = await update_appointment(
                    session,
                    redis,
                    principal=principal,
                    appointment=current,
                    changes=changes,
                )
            elif draft.kind == DraftKind.CANCEL:
                current = await get_appointment(
                    session,
                    principal=principal,
                    appointment_id=UUID(draft.payload["appointment_id"]),
                )
                if current is None:
                    raise AiCommandExecutionError(
                        "Agendamento não encontrado ou fora do seu escopo."
                    )
                result = await update_appointment(
                    session,
                    redis,
                    principal=principal,
                    appointment=current,
                    changes={"status": AppointmentStatus.CANCELLED},
                )
            elif draft.kind == DraftKind.EXPENSE:
                competence_date = date.fromisoformat(
                    draft.payload["competence_date"]
                )
                entry_status = parse_expense_status(draft.payload.get("status"))
                cash_raw = (draft.payload.get("cash_date") or "").strip()
                cash_date: date | None = (
                    date.fromisoformat(cash_raw) if cash_raw else None
                )
                if entry_status == FinancialEntryStatus.PAID and cash_date is None:
                    cash_date = competence_date
                today = datetime.now(
                    ZoneInfo(settings.default_tenant_timezone)
                ).date()
                permission_error = _expense_permission_error(
                    principal.role,
                    competence_date=competence_date,
                    status=entry_status,
                    cash_date=cash_date,
                    today=today,
                )
                if permission_error is not None:
                    raise AiCommandExecutionError(permission_error)
                category = parse_expense_category(draft.payload.get("category"))
                amount = parse_decimal_amount(draft.payload.get("amount"))
                description = (draft.payload.get("description") or "").strip()
                if len(description) < 2:
                    raise AiCommandExecutionError(
                        "Rascunho sem descrição válida. Peça a despesa novamente."
                    )
                account_id = UUID(draft.payload["account_id"])
                account = await session.get(FinancialAccount, account_id)
                if account is None or not account.is_active:
                    raise AiCommandExecutionError(
                        "Conta não encontrada ou inativa para este rascunho."
                    )
                body = FinancialEntryCreateRequest(
                    account_id=account.id,
                    type=FinancialEntryType.EXPENSE,
                    category=category,
                    description=description,
                    amount=amount,
                    competence_date=competence_date,
                    cash_date=cash_date,
                    status=entry_status,
                )
                try:
                    result = await create_entry(
                        session,
                        tenant_id=principal.tenant_id,
                        created_by=principal.user_id,
                        body=body,
                    )
                except FinanceNotFoundError as exc:
                    raise AiCommandExecutionError(
                        "Conta não encontrada ou fora do seu escopo."
                    ) from exc
                except FinanceValidationError as exc:
                    raise AiCommandExecutionError(str(exc)) from exc
            else:  # pragma: no cover — proteção contra rascunho adulterado
                raise AiCommandExecutionError("Tipo de rascunho inválido.")
        except (KeyError, ValueError) as exc:
            raise AiCommandExecutionError("Rascunho inválido ou expirado.") from exc
        except AiCommandExecutionError:
            raise
        except (
            ForbiddenAgendaError,
            InvalidAppointmentError,
            AgendaBusyError,
            SlotUnavailableError,
            QuotaUnavailableError,
        ) as exc:
            await session.rollback()
            raise AiCommandExecutionError(_friendly_execution_error(exc)) from exc

        await delete_draft(
            redis,
            tenant_id=principal.tenant_id,
            draft_id=draft_id,
        )
        return result
    finally:
        await redis.delete(lock_key)

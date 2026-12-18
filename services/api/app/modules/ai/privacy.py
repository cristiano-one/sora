"""Pseudonimização reversível de PII para qualquer provedor de LLM.

Arquitetura (Zero-Leak):
- Camada 1: entidades conhecidas do tenant (nomes/telefones/e-mails/endereços);
- Camada 2: regex + validação algorítmica (CPF/CNPJ, Luhn de cartão, telefone
  brasileiro, e-mail, CEP, endereço e chave de acesso de 44 dígitos);
- Camada 3: NER local opcional (preparado via ``AI_PRIVACY_NER_MODE``, desligado
  por padrão para não bloquear o event loop).

Os dados reais ficam apenas em um cofre temporário no Redis, cifrado com
Fernet (``ENCRYPTION_KEY``), prefixado pelo tenant e com TTL curto. O modelo
externo vê apenas tokens determinísticos no formato ``<<TIPO_N>>``.
"""

from __future__ import annotations

import json
import logging
import re
import unicodedata
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from enum import StrEnum
from typing import Any
from uuid import UUID

from app.core.config import settings
from app.core.crypto import decrypt_text as _crypto_decrypt_text
from app.core.crypto import encrypt_text as _crypto_encrypt_text
from app.core.redis import tenant_key
from redis.asyncio import Redis

logger = logging.getLogger(__name__)


class PiiEntityType(StrEnum):
    """Tipos de entidade mascarados antes de chegar ao modelo."""

    PERSON = "PERSON"
    CLIENT = "CLIENT"
    PROFESSIONAL = "PROFESSIONAL"
    CPF = "CPF"
    CNPJ = "CNPJ"
    PHONE = "PHONE"
    EMAIL = "EMAIL"
    ZIP = "ZIP"
    ADDRESS = "ADDRESS"
    CARD = "CARD"
    ACCESS_KEY = "ACCESS_KEY"


TOKEN_PREFIXES: dict[PiiEntityType, str] = {
    PiiEntityType.PERSON: "PESSOA",
    PiiEntityType.CLIENT: "CLIENTE",
    PiiEntityType.PROFESSIONAL: "PROFISSIONAL",
    PiiEntityType.CPF: "CPF",
    PiiEntityType.CNPJ: "CNPJ",
    PiiEntityType.PHONE: "TEL",
    PiiEntityType.EMAIL: "EMAIL",
    PiiEntityType.ZIP: "CEP",
    PiiEntityType.ADDRESS: "ENDERECO",
    PiiEntityType.CARD: "CARTAO",
    PiiEntityType.ACCESS_KEY: "DOC",
}

_PREFIX_ALIASES: dict[str, PiiEntityType] = {
    prefix: entity_type for entity_type, prefix in TOKEN_PREFIXES.items()
}
_PREFIX_ALIASES.setdefault("CHAVE", PiiEntityType.ACCESS_KEY)
_PREFIX_ALIASES.setdefault("DOC", PiiEntityType.ACCESS_KEY)

_NAME_TYPES = frozenset(
    {
        PiiEntityType.PERSON,
        PiiEntityType.CLIENT,
        PiiEntityType.PROFESSIONAL,
    }
)
_NUMERIC_TYPES = frozenset(
    {
        PiiEntityType.CPF,
        PiiEntityType.CNPJ,
        PiiEntityType.CARD,
        PiiEntityType.ACCESS_KEY,
        PiiEntityType.ZIP,
    }
)

_TOKEN_RE = re.compile(r"<<([A-Z]+)_(\d+)>>")
_ANY_MARKER_RE = re.compile(r"<<[^<>]*>>")
_FLEX_SPACE_RE = re.compile(r"\s+")


def token_prefix(entity_type: PiiEntityType) -> str:
    """Prefixo legível do token para um tipo de entidade."""
    return TOKEN_PREFIXES[entity_type]


def vault_key(tenant_id: UUID, *, scope: str, session_id: str) -> str:
    """Chave Redis do cofre sempre prefixada pelo tenant."""
    return tenant_key(tenant_id, "ai", "pii", scope, str(session_id))


def encrypt_text(value: str) -> str:
    """Cifra o conteúdo serializado do cofre (Fernet/ENCRYPTION_KEY)."""
    return _crypto_encrypt_text(value)


def decrypt_text(value: str) -> str:
    """Decifra o conteúdo do cofre; falha fechada em conteúdo inválido."""
    return _crypto_decrypt_text(value)


# ---------------------------------------------------------------------------
# Validadores algorítmicos
# ---------------------------------------------------------------------------


def _only_digits(value: str) -> str:
    return re.sub(r"\D", "", value)


def is_valid_cpf(value: str) -> bool:
    """Valida os dois dígitos verificadores do CPF."""
    digits = _only_digits(value)
    if len(digits) != 11 or len(set(digits)) == 1:
        return False
    try:
        numbers = [int(char) for char in digits]
    except ValueError:
        return False
    total = sum(numbers[index] * (10 - index) for index in range(9))
    first = (total * 10) % 11
    if first == 10:
        first = 0
    if first != numbers[9]:
        return False
    total = sum(numbers[index] * (11 - index) for index in range(10))
    second = (total * 10) % 11
    if second == 10:
        second = 0
    return second == numbers[10]


def is_valid_cnpj(value: str) -> bool:
    """Valida os dois dígitos verificadores do CNPJ."""
    digits = _only_digits(value)
    if len(digits) != 14 or len(set(digits)) == 1:
        return False
    try:
        numbers = [int(char) for char in digits]
    except ValueError:
        return False
    weights_one = (5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2)
    total = sum(number * weight for number, weight in zip(numbers[:12], weights_one, strict=True))
    first = 11 - (total % 11)
    if first >= 10:
        first = 0
    if first != numbers[12]:
        return False
    weights_two = (6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2)
    total = sum(number * weight for number, weight in zip(numbers[:13], weights_two, strict=True))
    second = 11 - (total % 11)
    if second >= 10:
        second = 0
    return second == numbers[13]


def is_valid_card(value: str) -> bool:
    """Valida número de cartão (13-19 dígitos) pelo algoritmo de Luhn."""
    digits = _only_digits(value)
    if not 13 <= len(digits) <= 19 or len(set(digits)) == 1:
        return False
    total = 0
    parity = len(digits) % 2
    for index, char in enumerate(digits):
        digit = int(char)
        if index % 2 == parity:
            digit *= 2
            if digit > 9:
                digit -= 9
        total += digit
    return total % 10 == 0


def normalize_br_phone(value: str) -> str:
    """Normaliza telefone brasileiro removendo DDI 55 quando presente."""
    digits = _only_digits(value)
    if digits.startswith("55") and len(digits) in (12, 13):
        digits = digits[2:]
    return digits


def is_valid_br_phone(value: str) -> bool:
    """Valida DDD + assinante brasileiro (fixo 8 dígitos ou móvel 9)."""
    raw_digits = _only_digits(value)
    if len(raw_digits) not in (10, 11, 12, 13):
        return False
    digits = normalize_br_phone(value)
    if len(digits) not in (10, 11) or len(set(digits)) == 1:
        return False
    ddd = digits[:2]
    if ddd[0] == "0" or not ("11" <= ddd <= "99"):
        return False
    subscriber = digits[2:]
    if len(subscriber) == 9:
        return subscriber[0] == "9"
    return subscriber[0] in "2345"


def _normalize_value(entity_type: PiiEntityType, value: str) -> str:
    if entity_type == PiiEntityType.PHONE:
        return normalize_br_phone(value) or value.strip()
    if entity_type in _NUMERIC_TYPES:
        digits = _only_digits(value)
        return digits or value.strip().lower()
    if entity_type == PiiEntityType.EMAIL:
        return value.strip().lower()
    decomposed = unicodedata.normalize("NFKD", value.strip())
    ascii_text = "".join(
        char for char in decomposed if not unicodedata.combining(char)
    ).casefold()
    return _FLEX_SPACE_RE.sub(" ", ascii_text)


# ---------------------------------------------------------------------------
# Detecção determinística
# ---------------------------------------------------------------------------

_CAP_WORD = r"[A-ZÀ-Ý][A-Za-zÀ-ÿ'.-]*"
_NAME_SEQUENCE = (
    rf"{_CAP_WORD}(?:\s+(?:(?i:da|de|do|das|dos|e)\s+)?{_CAP_WORD}){{0,4}}"
)
_NAME_SEQUENCE_MULTI = (
    rf"{_CAP_WORD}(?:\s+(?:(?i:da|de|do|das|dos|e)\s+)?{_CAP_WORD}){{1,4}}"
)

_CPF_RE = re.compile(
    r"(?<!\d)\d{3}(?:\.|\s)?\d{3}(?:\.|\s)?\d{3}(?:-|\s)?\d{2}(?!\d)"
)
_CNPJ_RE = re.compile(
    r"(?<!\d)\d{2}(?:\.|\s)?\d{3}(?:\.|\s)?\d{3}(?:/|\s)?\d{4}(?:-|\s)?\d{2}(?!\d)"
)
_ACCESS_KEY_RE = re.compile(r"(?<!\d)\d{44}(?!\d)")
_CARD_CANDIDATE_RE = re.compile(r"(?<![\d-])(?:\d[ -]?){12,18}\d(?![\d-])")
_PHONE_RE = re.compile(
    r"(?<![\d])(?:(?:\+?55)\s*)?(?:\(\d{2}\)|\d{2})\s?"
    r"(?:9?\d{4})[-\s.]?\d{4}(?!\d)"
)
_EMAIL_RE = re.compile(
    r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+\b"
)
_ZIP_RE = re.compile(r"(?<!\d)\d{5}-\d{3}(?!\d)")
_ZIP_CONTEXT_RE = re.compile(r"(?i)\bCEP\s*:?\s*(\d{5}-?\d{3})\b")
_ADDRESS_RE = re.compile(
    r"(?i)\b(?:Rua|Avenida|Av\.?|Alameda|Travessa|Praça|Praca|Estrada|Rodovia)\s+"
    r"[A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9\s,'/-]{1,140}?"
    r"(?=\s*[.;!?]|\s+(?:e|com|em|para)\b|$)"
)
_ADDRESS_COMPLEMENTS = frozenset(
    {
        "sala",
        "apto",
        "ap",
        "bloco",
        "casa",
        "loja",
        "quadra",
        "lote",
        "torre",
        "andar",
        "fundos",
    }
)


def _trim_address_match(raw: str) -> str:
    """Evita engolir entidades seguintes separadas por vírgula."""
    parts = raw.split(",")
    kept = [parts[0].strip()]
    for part in parts[1:]:
        stripped = part.strip()
        if not stripped:
            break
        words = [word for word in stripped.split() if word]
        first = words[0]
        is_number = first[0].isdigit() if first else False
        is_complement = (
            first.casefold() in _ADDRESS_COMPLEMENTS if first else False
        )
        is_capitalized = bool(words) and all(
            (not word[0].isalpha()) or word[0].isupper() for word in words
        )
        if not (is_number or is_complement or is_capitalized):
            break
        kept.append(stripped)
    return ", ".join(kept)

_NAME_HEURISTIC_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(
        rf"(?i:meu nome(?: completo)?\s+(?:é|e)|me chamo)\s+(?P<name>{_NAME_SEQUENCE})"
    ),
    re.compile(
        rf"(?i:aqui\s+(?:é|e))\s+(?:(?i:o|a)\s+)?(?P<name>{_NAME_SEQUENCE})"
    ),
    re.compile(rf"(?i:sou)\s+(?:(?i:o|a)\s+)?(?P<name>{_NAME_SEQUENCE})"),
    re.compile(
        rf"(?i:agendar|agende|marcar|marque|reservar|reserve|reagendar|"
        rf"reagende|cancelar|cancele)\s+(?i:para)\s+"
        rf"(?:(?i:o|a)\s+)?(?:(?i:cliente|paciente)\s+)?(?P<name>{_NAME_SEQUENCE})"
    ),
    re.compile(
        rf"(?i:(?:confirmar|falar|avisar|ligar|enviar|atender)\s+"
        rf"(?:para|com)\s+(?:(?:o|a)\s+)?)(?P<name>{_NAME_SEQUENCE})"
    ),
    re.compile(rf"(?i:cliente|paciente)\s+(?P<name>{_NAME_SEQUENCE})"),
    re.compile(
        rf"(?i:(?:é|e)\s+(?:o|a)\s+)(?P<name>{_NAME_SEQUENCE_MULTI})"
    ),
    re.compile(
        rf"(?i:\b(?:do|da)\s+)(?P<name>{_NAME_SEQUENCE_MULTI})"
    ),
    re.compile(
        rf"(?i:\b(?:nome|telefone|e-?mail|whatsapp|endereço)\b"
        rf"[^.,;!?\n]{{0,30}}?\b(?:é|e)\s+)(?P<name>{_NAME_SEQUENCE_MULTI})"
    ),
)

_NAME_STOPWORDS = frozenset(
    {
        "sim",
        "nao",
        "ola",
        "oi",
        "bom",
        "boa",
        "dia",
        "tarde",
        "noite",
        "obrigado",
        "obrigada",
        "por",
        "favor",
        "cliente",
        "paciente",
        "doutor",
        "doutora",
        "dra",
        "dr",
    }
)


@dataclass(frozen=True)
class _Candidate:
    entity_type: PiiEntityType
    start: int
    end: int
    value: str
    priority: int
    heuristic: bool = False


def _looks_like_name(value: str) -> bool:
    words = [word.strip(".-'") for word in value.split() if word.strip(".-'")]
    if not words:
        return False
    normalized = [_normalize_value(PiiEntityType.PERSON, word) for word in words]
    if all(word in _NAME_STOPWORDS for word in normalized):
        return False
    return any(len(word) >= 2 for word in normalized)


_ACCENT_CLASSES = {
    "a": "aàáâãä",
    "c": "cç",
    "e": "eèéêë",
    "i": "iìíîï",
    "n": "nñ",
    "o": "oòóôõö",
    "u": "uùúûü",
    "y": "yýÿ",
}


def _accent_char_pattern(char: str) -> str:
    decomposed = unicodedata.normalize("NFKD", char)
    base = "".join(
        item for item in decomposed if not unicodedata.combining(item)
    ).lower()
    if len(base) == 1 and base in _ACCENT_CLASSES:
        return f"[{_ACCENT_CLASSES[base]}]"
    return re.escape(char)


def _known_value_pattern(value: str) -> re.Pattern[str]:
    parts: list[str] = []
    for char in value.strip():
        if char.isspace():
            if not parts or parts[-1] != r"\s+":
                parts.append(r"\s+")
        else:
            parts.append(_accent_char_pattern(char))
    body = "".join(parts)
    return re.compile(rf"(?<![\w]){body}(?![\w])", re.IGNORECASE)


def _detect_known(
    text: str,
    entries: Iterable[VaultEntry],
) -> list[_Candidate]:
    candidates: list[_Candidate] = []
    ordered = sorted(entries, key=lambda entry: len(entry.value), reverse=True)
    for entry in ordered:
        value = entry.value.strip()
        if not value:
            continue
        pattern = _known_value_pattern(value)
        for match in pattern.finditer(text):
            candidates.append(
                _Candidate(
                    entity_type=entry.entity_type,
                    start=match.start(),
                    end=match.end(),
                    value=match.group(0),
                    priority=100,
                )
            )
    return candidates


def _detect_regex(text: str, *, allow_heuristics: bool = True) -> list[_Candidate]:
    candidates: list[_Candidate] = []

    def add(entity_type: PiiEntityType, start: int, end: int, priority: int) -> None:
        candidates.append(
            _Candidate(
                entity_type=entity_type,
                start=start,
                end=end,
                value=text[start:end],
                priority=priority,
            )
        )

    for match in _ACCESS_KEY_RE.finditer(text):
        add(PiiEntityType.ACCESS_KEY, match.start(), match.end(), 95)

    for match in _CPF_RE.finditer(text):
        raw = match.group(0)
        if is_valid_cpf(raw):
            add(PiiEntityType.CPF, match.start(), match.end(), 90)

    for match in _CNPJ_RE.finditer(text):
        raw = match.group(0)
        if is_valid_cnpj(raw):
            add(PiiEntityType.CNPJ, match.start(), match.end(), 90)

    for match in _CARD_CANDIDATE_RE.finditer(text):
        raw = match.group(0)
        if is_valid_card(raw):
            add(PiiEntityType.CARD, match.start(), match.end(), 80)

    for match in _PHONE_RE.finditer(text):
        raw = match.group(0)
        if is_valid_br_phone(raw):
            add(PiiEntityType.PHONE, match.start(), match.end(), 70)

    for match in _EMAIL_RE.finditer(text):
        add(PiiEntityType.EMAIL, match.start(), match.end(), 90)

    for match in _ZIP_RE.finditer(text):
        add(PiiEntityType.ZIP, match.start(), match.end(), 75)
    for match in _ZIP_CONTEXT_RE.finditer(text):
        if match.start(1) >= 0:
            add(PiiEntityType.ZIP, match.start(1), match.end(1), 76)

    for match in _ADDRESS_RE.finditer(text):
        trimmed = _trim_address_match(match.group(0))
        if trimmed:
            candidates.append(
                _Candidate(
                    entity_type=PiiEntityType.ADDRESS,
                    start=match.start(),
                    end=match.start() + len(trimmed),
                    value=trimmed,
                    priority=65,
                )
            )

    if not allow_heuristics:
        return candidates

    for pattern in _NAME_HEURISTIC_PATTERNS:
        for match in pattern.finditer(text):
            group = match.group("name")
            if not _looks_like_name(group):
                continue
            candidates.append(
                _Candidate(
                    entity_type=PiiEntityType.PERSON,
                    start=match.start("name"),
                    end=match.end("name"),
                    value=group,
                    priority=40,
                    heuristic=True,
                )
            )
    bare = re.fullmatch(rf"\s*(?P<name>{_NAME_SEQUENCE_MULTI})\s*", text)
    if bare is not None and _looks_like_name(bare.group("name")):
        candidates.append(
            _Candidate(
                entity_type=PiiEntityType.PERSON,
                start=bare.start("name"),
                end=bare.end("name"),
                value=bare.group("name"),
                priority=35,
                heuristic=True,
            )
        )
    return candidates


def _select_candidates(candidates: list[_Candidate]) -> list[_Candidate]:
    known = [item for item in candidates if not item.heuristic]
    heuristic = [item for item in candidates if item.heuristic]
    filtered_heuristic = [
        item
        for item in heuristic
        if not any(
            item.start < other.end and other.start < item.end
            for other in known
        )
    ]
    combined = [*known, *filtered_heuristic]
    combined.sort(key=lambda item: (item.start, -(item.end - item.start), -item.priority))
    selected: list[_Candidate] = []
    cursor = 0
    for item in combined:
        if item.start < cursor:
            continue
        selected.append(item)
        cursor = item.end
    return selected


def _optional_ner(text: str) -> list[_Candidate]:
    """Camada 3 opcional (spaCy) — desligada por padrão.

    A dependência é opcional e não é instalada no container padrão. O modo
    síncrono nunca carrega spaCy dentro do event loop; quem precisar do NER
    deve usar ``redact_text_async`` (que executa em ``to_thread``).
    """
    mode = (settings.ai_privacy_ner_mode or "off").strip().lower()
    if mode not in ("hybrid", "spacy"):
        return []
    logger.debug(
        "NER local (%s) não executado no caminho síncrono; usando modo determinístico",
        mode,
    )
    return []


async def _detect_ner_async(text: str) -> list[_Candidate]:  # pragma: no cover
    import asyncio

    mode = (settings.ai_privacy_ner_mode or "off").strip().lower()
    if mode not in ("hybrid", "spacy") or len(text) > 1000:
        return []
    try:
        import spacy  # type: ignore[import-not-found]
    except Exception:
        logger.debug("AI_PRIVACY_NER_MODE=%s, mas spaCy não está instalado", mode)
        return []

    def run() -> list[_Candidate]:
        nlp = spacy.load("pt_core_news_sm")
        doc = nlp(text)
        found: list[_Candidate] = []
        for entity in doc.ents:
            if entity.label_ in ("PER", "PERSON"):
                start = int(entity.start_char)
                end = int(entity.end_char)
                value = text[start:end]
                if _looks_like_name(value):
                    found.append(
                        _Candidate(
                            entity_type=PiiEntityType.PERSON,
                            start=start,
                            end=end,
                            value=value,
                            priority=30,
                            heuristic=True,
                        )
                    )
        return found

    try:
        return await asyncio.to_thread(run)
    except Exception:
        logger.debug("Falha ao executar NER local; usando modo determinístico")
        return []


@dataclass(frozen=True)
class VaultEntry:
    """Entrada do cofre: token <-> valor real."""

    token: str
    entity_type: PiiEntityType
    value: str
    normalized: str


class PiiVault:
    """Cofre de pseudonimização reversível por tenant/sessão."""

    def __init__(
        self,
        tenant_id: UUID,
        scope: str = "default",
        session_id: str = "default",
        redis: Redis | None = None,
    ) -> None:
        self.tenant_id = tenant_id
        self.scope = scope
        self.session_id = str(session_id)
        self.redis = redis
        self._entries: dict[str, VaultEntry] = {}
        self._reverse: dict[tuple[PiiEntityType, str], str] = {}
        self._counters: dict[PiiEntityType, int] = {}

    @property
    def key(self) -> str:
        return vault_key(self.tenant_id, scope=self.scope, session_id=self.session_id)

    @property
    def entries(self) -> dict[str, VaultEntry]:
        return dict(self._entries)

    @property
    def has_entries(self) -> bool:
        return bool(self._entries)

    @classmethod
    def ephemeral(
        cls,
        tenant_id: UUID,
        scope: str = "default",
        session_id: str = "default",
    ) -> PiiVault:
        """Cofre em memória para uma única chamada sem Redis."""
        return cls(tenant_id=tenant_id, scope=scope, session_id=session_id)

    @classmethod
    async def load(
        cls,
        redis: Redis | None,
        *,
        tenant_id: UUID,
        scope: str,
        session_id: str,
    ) -> PiiVault:
        vault = cls(
            tenant_id=tenant_id,
            scope=scope,
            session_id=session_id,
            redis=redis,
        )
        if redis is None:
            return vault
        raw = await redis.get(vault.key)
        if raw is None:
            return vault
        text = raw.decode("utf-8") if isinstance(raw, bytes) else str(raw)
        try:
            decoded = decrypt_text(text)
            vault._deserialize(decoded)
        except Exception:
            logger.warning(
                "Cofre PII inválido/ilegível descartado (tenant_id=%s, scope=%s)",
                tenant_id,
                scope,
            )
            vault._reset()
        return vault

    @classmethod
    async def clear_session(
        cls,
        redis: Redis | None,
        *,
        tenant_id: UUID,
        scope: str,
        session_id: str,
    ) -> None:
        if redis is None:
            return
        await redis.delete(
            vault_key(tenant_id, scope=scope, session_id=session_id)
        )

    def _reset(self) -> None:
        self._entries.clear()
        self._reverse.clear()
        self._counters.clear()

    def _serialize(self) -> str:
        payload = {
            "version": 1,
            "tenant_id": str(self.tenant_id),
            "counters": {
                entity_type.value: count
                for entity_type, count in self._counters.items()
            },
            "entries": [
                {
                    "token": entry.token,
                    "type": entry.entity_type.value,
                    "value": entry.value,
                    "normalized": entry.normalized,
                }
                for entry in self._entries.values()
            ],
        }
        return json.dumps(payload, ensure_ascii=False)

    def _deserialize(self, raw: str) -> None:
        data = json.loads(raw)
        if not isinstance(data, dict):
            raise ValueError("Cofre inválido")
        if str(data.get("tenant_id")) != str(self.tenant_id):
            raise ValueError("Cofre de outro tenant")
        entries = data.get("entries")
        if not isinstance(entries, list):
            raise ValueError("Cofre inválido")
        self._reset()
        for item in entries:
            if not isinstance(item, dict):
                continue
            token = item.get("token")
            type_raw = item.get("type")
            value = item.get("value")
            if (
                not isinstance(token, str)
                or not isinstance(type_raw, str)
                or not isinstance(value, str)
            ):
                continue
            try:
                entity_type = PiiEntityType(type_raw)
            except ValueError:
                continue
            normalized = _normalize_value(entity_type, value)
            entry = VaultEntry(
                token=token,
                entity_type=entity_type,
                value=value,
                normalized=normalized,
            )
            self._entries[token] = entry
            self._reverse[(entity_type, normalized)] = token
        counters = data.get("counters")
        if isinstance(counters, dict):
            for key, value in counters.items():
                try:
                    entity_type = PiiEntityType(str(key))
                    self._counters[entity_type] = int(value)
                except (ValueError, TypeError):
                    continue
        for token in self._entries:
            match = _TOKEN_RE.fullmatch(token)
            if match:
                prefix, index = match.group(1), int(match.group(2))
                mapped_type = _PREFIX_ALIASES.get(prefix)
                if mapped_type is not None:
                    current = self._counters.get(mapped_type, 0)
                    self._counters[mapped_type] = max(current, index)

    async def save(self) -> None:
        if self.redis is None:
            return
        ttl = max(1, int(settings.ai_privacy_ttl_seconds))
        await self.redis.set(
            self.key,
            encrypt_text(self._serialize()),
            ex=ttl,
        )

    async def clear(self) -> None:
        self._reset()
        if self.redis is not None:
            await self.redis.delete(self.key)

    async def delete(self) -> None:
        """Compatibilidade: apaga o cofre e limpa a memória local."""
        await self.clear()

    def _lookup(self, entity_type: PiiEntityType, normalized: str) -> str | None:
        token = self._reverse.get((entity_type, normalized))
        if token is not None:
            return token
        if entity_type in _NAME_TYPES:
            for name_type in _NAME_TYPES:
                token = self._reverse.get((name_type, normalized))
                if token is not None:
                    return token
        return None

    def _allocate(
        self,
        entity_type: PiiEntityType,
        value: str,
        normalized: str,
    ) -> str:
        index = self._counters.get(entity_type, 0) + 1
        token = f"<<{token_prefix(entity_type)}_{index}>>"
        while token in self._entries:
            index += 1
            token = f"<<{token_prefix(entity_type)}_{index}>>"
        self._counters[entity_type] = index
        entry = VaultEntry(
            token=token,
            entity_type=entity_type,
            value=value,
            normalized=normalized,
        )
        self._entries[token] = entry
        self._reverse[(entity_type, normalized)] = token
        return token

    def register_known(
        self,
        value: str | None,
        entity_type: PiiEntityType,
    ) -> str | None:
        """Registra uma entidade conhecida do banco no cofre."""
        if not settings.ai_privacy_enabled:
            return None
        if value is None:
            return None
        cleaned = value.strip()
        if len(cleaned) < 2 or "<<" in cleaned or ">>" in cleaned:
            return None
        normalized = _normalize_value(entity_type, cleaned)
        if not normalized:
            return None
        existing = self._lookup(entity_type, normalized)
        if existing is not None:
            return existing
        return self._allocate(entity_type, cleaned, normalized)

    def register_entities(
        self,
        entities: Iterable[tuple[str | None, PiiEntityType]]
        | Mapping[PiiEntityType, Iterable[str | None]]
        | Mapping[str, PiiEntityType],
    ) -> None:
        if isinstance(entities, Mapping):
            for key, value in entities.items():
                if isinstance(key, PiiEntityType):
                    values = (
                        value
                        if isinstance(value, (list, tuple, set, frozenset))
                        else [value]
                    )
                    for item in values:
                        if isinstance(item, str) or item is None:
                            self.register_known(item, key)
                elif isinstance(value, PiiEntityType):
                    values = (
                        key
                        if isinstance(key, (list, tuple, set, frozenset))
                        else [key]
                    )
                    for item in values:
                        if isinstance(item, str) or item is None:
                            self.register_known(item, value)
            return
        for value, entity_type in entities:
            self.register_known(value, entity_type)

    def _token_for(self, entity_type: PiiEntityType, value: str) -> str | None:
        cleaned = value.strip()
        if not cleaned:
            return None
        normalized = _normalize_value(entity_type, cleaned)
        if not normalized:
            return None
        existing = self._lookup(entity_type, normalized)
        if existing is not None:
            return existing
        return self._allocate(entity_type, cleaned, normalized)

    def redact_text(
        self,
        text: str,
        known_entities: (
            Iterable[tuple[str | None, PiiEntityType]]
            | Mapping[PiiEntityType, Iterable[str | None]]
            | Mapping[str, PiiEntityType]
            | None
        ) = None,
        *,
        allow_heuristics: bool = True,
    ) -> str:
        """Substitui PII conhecida/heurística/regex por tokens tipados."""
        if not settings.ai_privacy_enabled:
            return text
        if not text:
            return text
        if known_entities:
            self.register_entities(known_entities)
        candidates = _detect_known(text, self._entries.values())
        candidates.extend(
            _detect_regex(text, allow_heuristics=allow_heuristics)
        )
        if allow_heuristics:
            candidates.extend(_optional_ner(text))
        selected = _select_candidates(candidates)
        if not selected:
            return text

        parts: list[str] = []
        cursor = 0
        for item in selected:
            token = self._token_for(item.entity_type, item.value)
            if token is None:
                continue
            parts.append(text[cursor : item.start])
            parts.append(token)
            cursor = item.end
        parts.append(text[cursor:])
        return "".join(parts)

    def restore_text(self, text: str) -> str:
        """Restaura tokens conhecidos; tokens inventados permanecem."""
        if not text or not settings.ai_privacy_enabled:
            return text

        def replace(match: re.Match[str]) -> str:
            token = match.group(0)
            entry = self._entries.get(token)
            if entry is None:
                return token
            return entry.value

        return _TOKEN_RE.sub(replace, text)

    def unmask_input(self, text: str) -> str:
        """Resolve tokens recebidos do LLM antes de consultar o banco."""
        return self.restore_text(text)

    def has_unresolved_tokens(self, text: str) -> bool:
        if not text:
            return False
        if "<<" in text or ">>" in text:
            return True
        return bool(_ANY_MARKER_RE.search(text))

    def extract_tokens(self, text: str) -> set[str]:
        return {match.group(0) for match in _TOKEN_RE.finditer(text)}

    async def redact_text_async(
        self,
        text: str,
        known_entities: (
            Iterable[tuple[str | None, PiiEntityType]]
            | Mapping[PiiEntityType, Iterable[str | None]]
            | Mapping[str, PiiEntityType]
            | None
        ) = None,
        *,
        allow_heuristics: bool = True,
    ) -> str:
        """Versão assíncrona que aceita NER opcional via ``to_thread``."""
        if not settings.ai_privacy_enabled:
            return text
        if not text:
            return text
        if known_entities:
            self.register_entities(known_entities)
        candidates = _detect_known(text, self._entries.values())
        candidates.extend(
            _detect_regex(text, allow_heuristics=allow_heuristics)
        )
        if allow_heuristics:
            candidates.extend(await _detect_ner_async(text))
        selected = _select_candidates(candidates)
        if not selected:
            return text
        parts: list[str] = []
        cursor = 0
        for item in selected:
            token = self._token_for(item.entity_type, item.value)
            if token is None:
                continue
            parts.append(text[cursor : item.start])
            parts.append(token)
            cursor = item.end
        parts.append(text[cursor:])
        return "".join(parts)

    def restore_and_validate(self, text: str) -> str | None:
        """Restaura a saída do LLM e rejeita tokens desconhecidos/quebrados."""
        if not settings.ai_privacy_enabled:
            return text
        if self.has_unresolved_tokens(text) and not _TOKEN_RE.search(text):
            return None
        restored = self.restore_text(text)
        if self.has_unresolved_tokens(restored):
            return None
        if _ANY_MARKER_RE.search(restored):
            return None
        return restored


# ---------------------------------------------------------------------------
# Helpers de registro de entidades do domínio
# ---------------------------------------------------------------------------


def register_client_entities(vault: PiiVault | None, client: Any) -> None:
    """Registra nome/telefone/e-mail/endereço de um Client no cofre."""
    if vault is None or client is None:
        return
    vault.register_known(getattr(client, "full_name", None), PiiEntityType.CLIENT)
    vault.register_known(getattr(client, "phone", None), PiiEntityType.PHONE)
    vault.register_known(getattr(client, "email", None), PiiEntityType.EMAIL)
    vault.register_known(getattr(client, "address_zip", None), PiiEntityType.ZIP)
    street = getattr(client, "address_street", None)
    if street:
        number = getattr(client, "address_number", None)
        parts = [str(street).strip()]
        if number:
            parts.append(str(number).strip())
        complement = getattr(client, "address_complement", None)
        if complement:
            parts.append(str(complement).strip())
        address = " ".join(parts)
        vault.register_known(address, PiiEntityType.ADDRESS)
    neighborhood = getattr(client, "address_neighborhood", None)
    if neighborhood:
        vault.register_known(str(neighborhood).strip(), PiiEntityType.ADDRESS)


def redact_nested_values(value: Any, vault: PiiVault) -> Any:
    """Redige recursivamente strings de uma estrutura JSON (sem alterar chaves)."""
    if isinstance(value, str):
        return vault.redact_text(value)
    if isinstance(value, list):
        return [redact_nested_values(item, vault) for item in value]
    if isinstance(value, dict):
        return {
            key: redact_nested_values(item, vault)
            for key, item in value.items()
        }
    return value


def register_user_entities(
    vault: PiiVault | None,
    user: Any,
    *,
    professional: bool = False,
) -> None:
    """Registra nome de usuário/profissional do tenant no cofre."""
    if vault is None or user is None:
        return
    entity_type = (
        PiiEntityType.PROFESSIONAL
        if professional
        else PiiEntityType.PERSON
    )
    vault.register_known(getattr(user, "full_name", None), entity_type)

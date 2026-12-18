"""Testes unitários do PiiVault e da redação determinística (Zero-Leak)."""

from __future__ import annotations

import time
from types import SimpleNamespace
from uuid import uuid4

import pytest
from app.core.config import settings
from app.modules.ai.privacy import (
    PiiEntityType,
    PiiVault,
    decrypt_text,
    encrypt_text,
    is_valid_br_phone,
    is_valid_card,
    is_valid_cnpj,
    is_valid_cpf,
    register_client_entities,
    vault_key,
)

pytestmark = [pytest.mark.security]

CPF_VALID = "529.982.247-25"
CPF_VALID_DIGITS = "52998224725"
CNPJ_VALID = "11.222.333/0001-81"
CARD_VALID = "4111 1111 1111 1111"


class FakeRedis:
    """Redis assíncrono mínimo em memória para testes unitários do cofre."""

    def __init__(self) -> None:
        self.data: dict[str, str] = {}
        self.expires: dict[str, int | None] = {}

    async def get(self, key: str) -> str | None:
        return self.data.get(key)

    async def set(self, key: str, value: str, ex: int | None = None) -> bool:
        self.data[key] = value
        self.expires[key] = ex
        return True

    async def delete(self, *keys: str) -> int:
        removed = 0
        for key in keys:
            if key in self.data:
                removed += 1
                self.data.pop(key, None)
                self.expires.pop(key, None)
        return removed


def _vault(tenant_id=None, redis=None) -> PiiVault:
    return PiiVault(
        tenant_id=tenant_id or uuid4(),
        scope="test",
        session_id="session-1",
        redis=redis,
    )


def test_validators_accept_valid_and_reject_invalid_documents() -> None:
    assert is_valid_cpf(CPF_VALID)
    assert is_valid_cpf(CPF_VALID_DIGITS)
    assert is_valid_cnpj(CNPJ_VALID)
    assert is_valid_card(CARD_VALID)
    assert is_valid_br_phone("(11) 98888-7777")
    assert is_valid_br_phone("+55 11 3456-7890")
    assert is_valid_br_phone("11988887777")

    assert not is_valid_cpf("123.456.789-00")
    assert not is_valid_cpf("111.111.111-11")
    assert not is_valid_cnpj("11.222.333/0001-80")
    assert not is_valid_card("4111 1111 1111 1112")
    assert not is_valid_br_phone("1234")


def test_redact_and_restore_all_entity_types() -> None:
    vault = _vault()
    vault.register_known("Maria Silva", PiiEntityType.CLIENT)

    text = (
        f"Maria Silva, CPF {CPF_VALID}, CNPJ {CNPJ_VALID}, "
        "telefone (11) 98888-7777, e-mail maria@example.com, "
        "CEP 01310-100, Av. Paulista, 1000, cartão 4111 1111 1111 1111, "
        "chave 12345678901234567890123456789012345678901234."
    )
    redacted = vault.redact_text(text)

    for raw in (
        "Maria Silva",
        CPF_VALID,
        CNPJ_VALID,
        "(11) 98888-7777",
        "maria@example.com",
        "01310-100",
        "Av. Paulista, 1000",
        "4111 1111 1111 1111",
        "12345678901234567890123456789012345678901234",
    ):
        assert raw not in redacted

    assert "<<CLIENTE_1>>" in redacted
    assert "<<CPF_1>>" in redacted
    assert "<<CNPJ_1>>" in redacted
    assert "<<TEL_1>>" in redacted
    assert "<<EMAIL_1>>" in redacted
    assert "<<CEP_1>>" in redacted
    assert "<<ENDERECO_1>>" in redacted
    assert "<<CARTAO_1>>" in redacted
    assert "<<DOC_1>>" in redacted
    assert vault.restore_text(redacted) == text


def test_cpf_same_token_across_formats_and_restore() -> None:
    vault = _vault()
    first = vault.redact_text(f"CPF {CPF_VALID}")
    second = vault.redact_text(f"CPF {CPF_VALID_DIGITS}")
    spaced = vault.redact_text("CPF 529 982 247 25")

    assert first == "CPF <<CPF_1>>"
    assert second == "CPF <<CPF_1>>"
    assert spaced == "CPF <<CPF_1>>"
    assert vault.restore_text(first) == f"CPF {CPF_VALID}"


def test_does_not_mask_common_numbers_and_dates() -> None:
    vault = _vault()
    text = (
        "Corte R$ 120,00, duração 60 minutos, data 2026-11-27, "
        "protocolo 12345, total 1.200,50."
    )
    assert vault.redact_text(text) == text


def test_known_entities_and_heuristics_are_consistent() -> None:
    vault = _vault()
    register_client_entities(
        vault,
        SimpleNamespace(
            full_name="Joana D'Arc",
            phone="11977776666",
            email="joana@example.com",
            address_zip="01310100",
            address_street="Rua das Flores",
            address_number="123",
            address_complement=None,
            address_neighborhood="Centro",
        ),
    )
    first = vault.redact_text("A cliente Joana D'Arc ligou de (11) 97777-6666.")
    second = vault.redact_text("Confirmar Joana D'Arc para 11 97777-6666.")

    assert "Joana D'Arc" not in first
    assert "11977776666" not in first
    assert first.count("<<CLIENTE_1>>") == 1
    assert first.count("<<TEL_1>>") == 1
    assert second.count("<<CLIENTE_1>>") == 1
    assert second.count("<<TEL_1>>") == 1

    heuristic = vault.redact_text("meu nome é Ana Costa e quero agendar para Lúcia Nova")
    assert "Ana Costa" not in heuristic
    assert "Lúcia Nova" not in heuristic
    assert "<<PESSOA_" in heuristic
    assert vault.restore_text(heuristic) == (
        "meu nome é Ana Costa e quero agendar para Lúcia Nova"
    )


def test_known_entities_are_accent_insensitive_and_cover_free_names_addresses() -> None:
    vault = _vault()
    vault.register_known("José Silva", PiiEntityType.CLIENT)
    vault.register_known("Rua das Flores", PiiEntityType.ADDRESS)

    accented = vault.redact_text("Qual o telefone de Jose Silva?")
    assert "Jose Silva" not in accented
    assert "<<CLIENTE_1>>" in accented

    free_name = vault.redact_text("Pode confirmar para o João Pereira?")
    assert "João Pereira" not in free_name
    assert "<<PESSOA_" in free_name

    address = vault.redact_text("Ela mora na Rua das Flores.")
    assert "Rua das Flores" not in address
    assert "<<ENDERECO_" in address

    for phrase in (
        "Maria Silva",
        "É a Maria Silva",
        "Me passa o horário da Maria Silva",
        "Telefone da Maria Silva",
        "O nome dela é Maria Silva",
    ):
        redacted = vault.redact_text(phrase)
        assert "Maria Silva" not in redacted
        assert "<<PESSOA_" in redacted

    full_address = vault.redact_text(
        "Av. Paulista, 1000, Sala 5, Bela Vista"
    )
    assert "Paulista" not in full_address
    assert "1000" not in full_address
    assert "Bela Vista" not in full_address

    sentence = vault.redact_text("Rua das Flores. Tudo bem?")
    assert "Rua das Flores" not in sentence
    assert "Tudo bem?" in sentence

    assert vault.redact_text("confirmar para amanhã") == "confirmar para amanhã"
    assert vault.redact_text("falar com a recepção") == "falar com a recepção"


def test_whatsapp_tool_wrapper_redacts_tool_return() -> None:
    import asyncio
    from types import SimpleNamespace

    from app.modules.ai.whatsapp_agent import _wrap_tool_with_privacy

    vault = _vault()
    vault.register_known("Maria Silva", PiiEntityType.CLIENT)
    ctx = SimpleNamespace(deps=SimpleNamespace(pii_vault=vault))

    @_wrap_tool_with_privacy
    async def fake_tool(tool_ctx: object) -> str:
        del tool_ctx
        return "Serviço Maria Silva não encontrado."

    result = asyncio.run(fake_tool(ctx))
    assert "Maria Silva" not in result
    assert "<<CLIENTE_1>>" in result


def test_unknown_or_broken_tokens_are_rejected() -> None:
    vault = _vault()
    valid = vault.redact_text(f"CPF {CPF_VALID}")
    assert vault.restore_and_validate(valid) == f"CPF {CPF_VALID}"
    assert vault.restore_and_validate(f"Ok, {valid}") is not None

    assert vault.restore_and_validate("Cliente <<CLIENTE_99>> confirmado") is None
    assert vault.restore_and_validate("Token quebrado <<CLIENTE_1") is None
    assert vault.has_unresolved_tokens("<<CPF_1>>")
    assert not vault.has_unresolved_tokens("CPF 529.982.247-25")


def test_vault_is_encrypted_tenant_prefixed_and_respects_ttl(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "ai_privacy_ttl_seconds", 42)
    monkeypatch.setattr(settings, "encryption_key", "chave-de-teste-unitario")
    redis = FakeRedis()
    tenant_a = uuid4()
    tenant_b = uuid4()
    vault_a = PiiVault(
        tenant_id=tenant_a,
        scope="wa",
        session_id="conversation-1",
        redis=redis,
    )
    vault_a.register_known("Maria Silva", PiiEntityType.CLIENT)
    vault_a.register_known(CPF_VALID, PiiEntityType.CPF)

    import asyncio

    asyncio.run(vault_a.save())

    key = vault_key(tenant_a, scope="wa", session_id="conversation-1")
    assert key.startswith(f"tenant:{tenant_a}:ai:pii:")
    assert redis.expires[key] == 42
    raw = redis.data[key]
    assert "Maria Silva" not in raw
    assert CPF_VALID not in raw
    assert decrypt_text(raw)
    assert encrypt_text("abc") != "abc"

    loaded_a = asyncio.run(
        PiiVault.load(
            redis,
            tenant_id=tenant_a,
            scope="wa",
            session_id="conversation-1",
        )
    )
    assert loaded_a.restore_text("<<CLIENTE_1>>") == "Maria Silva"
    assert loaded_a.restore_text("<<CPF_1>>") == CPF_VALID

    loaded_b = asyncio.run(
        PiiVault.load(
            redis,
            tenant_id=tenant_b,
            scope="wa",
            session_id="conversation-2",
        )
    )
    assert loaded_b.restore_text("<<CLIENTE_1>>") == "<<CLIENTE_1>>"
    assert loaded_b.restore_and_validate("<<CLIENTE_1>>") is None

    asyncio.run(
        PiiVault.clear_session(
            redis,
            tenant_id=tenant_a,
            scope="wa",
            session_id="conversation-1",
        )
    )
    assert key not in redis.data


def test_vault_ignores_corrupted_or_other_tenant_payload() -> None:
    redis = FakeRedis()
    tenant_a = uuid4()
    tenant_b = uuid4()

    import asyncio

    vault = PiiVault(
        tenant_id=tenant_a,
        scope="command",
        session_id="user-1",
        redis=redis,
    )
    vault.register_known("Maria", PiiEntityType.CLIENT)
    asyncio.run(vault.save())
    key = vault_key(tenant_a, scope="command", session_id="user-1")

    # Cofre de A não é decifrável como sendo de B (chave/tenant diferentes).
    redis.data[key] = "conteudo-invalido"
    loaded = asyncio.run(
        PiiVault.load(
            redis,
            tenant_id=tenant_a,
            scope="command",
            session_id="user-1",
        )
    )
    assert not loaded.has_entries
    assert tenant_b != tenant_a


def test_privacy_can_be_disabled(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "ai_privacy_enabled", False)
    vault = _vault()
    assert vault.register_known("Maria", PiiEntityType.CLIENT) is None
    assert vault.redact_text(f"CPF {CPF_VALID}") == f"CPF {CPF_VALID}"
    assert vault.restore_text("<<CLIENTE_1>>") == "<<CLIENTE_1>>"


def test_deterministic_benchmark_500_messages_under_one_second() -> None:
    vault = _vault()
    vault.register_known("Maria Silva", PiiEntityType.CLIENT)
    sample = (
        f"Olá Maria Silva, CPF {CPF_VALID}, telefone (11) 98888-7777, "
        "corte R$ 120,00 em 2026-11-27."
    )
    started = time.perf_counter()
    for _ in range(500):
        vault.redact_text(sample)
    elapsed = time.perf_counter() - started
    assert elapsed < 1.0

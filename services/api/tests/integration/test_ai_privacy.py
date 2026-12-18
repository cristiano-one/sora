"""Testes de integração/segurança da privacidade LLM (PiiVault)."""

from __future__ import annotations

import re
from datetime import datetime, timedelta
from types import SimpleNamespace
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

import pytest
from app.core.config import settings
from app.core.crypto import encrypt_text
from app.models import UserRole
from app.modules.ai.commands import (
    _load_history,
    clear_command_memory,
)
from app.modules.ai.drafts import load_draft
from app.modules.ai.llm import compose_reply
from app.modules.ai.privacy import (
    PiiEntityType,
    PiiVault,
    vault_key,
)
from app.modules.ai.transcription import redact_transcript_for_llm
from pydantic_ai.messages import (
    ModelMessage,
    ModelMessagesTypeAdapter,
    ModelResponse,
    TextPart,
    ToolCallPart,
    ToolReturnPart,
)
from pydantic_ai.models.function import AgentInfo, FunctionModel

pytestmark = [pytest.mark.security, pytest.mark.integration]

LOGIN = "/api/v1/auth/login"
SETTINGS = "/api/v1/tenants/settings"
SIMULATE = "/api/v1/ai/whatsapp/simulate"
COMMAND = "/api/v1/ai/command"
CONVERSATIONS = "/api/v1/ai/conversations"
CLIENTS = "/api/v1/clients"
SERVICES = "/api/v1/services"
MODEL = "llama-3.3-70b-versatile"
KEY = "gsk_teste_privacidade_123"

CPF = "529.982.247-25"
CPF_DIGITS = "52998224725"


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _phone() -> str:
    return f"119{uuid4().int % 10**8:08d}"


async def _login(auth_client, user) -> str:
    response = await auth_client.post(
        LOGIN,
        json={
            "tenant_slug": user.tenant_slug,
            "email": user.email,
            "password": user.password,
        },
    )
    assert response.status_code == 200, response.text
    return response.json()["access_token"]


async def _configure_groq(auth_client, token: str) -> None:
    response = await auth_client.patch(
        SETTINGS,
        headers=_auth(token),
        json={
            "ai_provider": "groq",
            "ai_model": MODEL,
            "ai_api_key": KEY,
        },
    )
    assert response.status_code == 200, response.text


async def _create_client(
    auth_client,
    token: str,
    *,
    full_name: str,
    phone: str,
    email: str | None = None,
) -> dict[str, object]:
    response = await auth_client.post(
        CLIENTS,
        headers=_auth(token),
        json={
            "full_name": full_name,
            "phone": phone,
            "email": email,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _create_service(auth_client, token: str) -> dict[str, object]:
    response = await auth_client.post(
        SERVICES,
        headers=_auth(token),
        json={
            "name": f"Serviço {uuid4().hex[:6]}",
            "duration_minutes": 60,
            "buffer_minutes": 0,
            "price": "120.00",
            "cost": "20.00",
            "requires_deposit": False,
            "show_average_price": True,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def _payload_text(messages: list[ModelMessage]) -> str:
    return ModelMessagesTypeAdapter.dump_json(messages).decode("utf-8")


def _assert_no_pii(payload: str, secrets: tuple[str, ...]) -> None:
    for secret in secrets:
        assert secret not in payload, f"PII vazou no payload: {secret}"


async def test_command_payload_has_no_pii_and_restores_human_output(
    auth_client,
    tenant_users,
    test_redis,
    monkeypatch,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    token = await _login(auth_client, owner)
    await _configure_groq(auth_client, token)
    phone = _phone()
    email = f"maria-{uuid4().hex[:6]}@example.com"
    await _create_client(
        auth_client,
        token,
        full_name="Maria Silva",
        phone=phone,
        email=email,
    )

    captured: list[str] = []
    tool_returns: list[str] = []

    def model_function(messages: list[ModelMessage], _info: AgentInfo) -> ModelResponse:
        payload = _payload_text(messages)
        captured.append(payload)
        have_tool_return = any(
            isinstance(part, ToolReturnPart)
            for message in messages
            for part in getattr(message, "parts", [])
        )
        if not have_tool_return:
            tokens = re.findall(r"<<[A-Z_]+_\d+>>", payload)
            client_token = next(
                token for token in tokens if token.startswith("<<PESSOA_")
            )
            return ModelResponse(
                parts=[
                    ToolCallPart(
                        tool_name="consultar_cliente",
                        args={"termo": client_token},
                        tool_call_id="call-1",
                    )
                ]
            )
        for message in messages:
            for part in getattr(message, "parts", []):
                if isinstance(part, ToolReturnPart) and isinstance(part.content, str):
                    tool_returns.append(part.content)
        tokens = re.findall(r"<<[A-Z_]+_\d+>>", payload)
        client_token = next(
            token for token in tokens if token.startswith("<<PESSOA_")
        )
        return ModelResponse(
            parts=[
                TextPart(
                    content=(
                        f"Cliente {client_token} encontrado e pronto para agendar."
                    )
                )
            ]
        )

    monkeypatch.setattr(
        "app.modules.ai.agent.build_chat_model",
        lambda tenant_settings, fallback=False: FunctionModel(model_function),
    )

    response = await auth_client.post(
        COMMAND,
        headers=_auth(token),
        json={
            "text": (
                f"Quero agendar para Maria Silva, CPF {CPF}, "
                f"telefone {phone}."
            )
        },
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert "Maria Silva" in body["reply"]
    assert "<<" not in body["reply"]
    assert captured
    assert tool_returns
    for payload in captured:
        _assert_no_pii(
            payload,
            ("Maria Silva", phone, CPF, CPF_DIGITS, email),
        )
        assert "<<PESSOA_" in payload or payload == captured[-1]
    assert "<<CLIENTE_" in payload or "<<PESSOA_" in payload
    for returned in tool_returns:
        assert "Maria Silva" not in returned
        assert phone not in returned
        assert "<<PESSOA_" in returned or "<<CLIENTE_" in returned

    conversation_id = body["conversation_id"]
    history = await _load_history(
        test_redis,
        tenant_id=owner.tenant_id,
        user_id=owner.user_id,
        conversation_id=UUID(conversation_id),
    )
    assert history is not None
    history_payload = _payload_text(history)
    _assert_no_pii(
        history_payload,
        ("Maria Silva", phone, CPF, CPF_DIGITS, email),
    )
    assert re.search(r"<<(?:PESSOA|CLIENTE)_\d+>>", history_payload)

    key = vault_key(
        owner.tenant_id,
        scope="command",
        session_id=str(owner.user_id),
    )
    raw = await test_redis.get(key)
    assert raw is not None
    assert key.startswith(f"tenant:{owner.tenant_id}:ai:pii:")
    assert "Maria Silva" not in raw
    assert CPF not in raw
    assert CPF_DIGITS not in raw
    ttl = await test_redis.ttl(key)
    assert 0 < ttl <= settings.ai_privacy_ttl_seconds

    await clear_command_memory(
        test_redis,
        tenant_id=owner.tenant_id,
        user_id=owner.user_id,
        conversation_id=UUID(conversation_id),
    )
    assert await test_redis.get(key) is None
    assert (
        await _load_history(
            test_redis,
            tenant_id=owner.tenant_id,
            user_id=owner.user_id,
            conversation_id=UUID(conversation_id),
        )
        is None
    )


async def test_command_hallucinated_token_is_rejected(
    auth_client,
    tenant_users,
    test_redis,
    monkeypatch,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    token = await _login(auth_client, owner)
    await _configure_groq(auth_client, token)

    def model_function(_messages: list[ModelMessage], _info: AgentInfo) -> ModelResponse:
        return ModelResponse(
            parts=[
                TextPart(
                    content="Cliente <<CLIENTE_99>> confirmado com sucesso."
                )
            ]
        )

    monkeypatch.setattr(
        "app.modules.ai.agent.build_chat_model",
        lambda tenant_settings, fallback=False: FunctionModel(model_function),
    )
    response = await auth_client.post(
        COMMAND,
        headers=_auth(token),
        json={"text": "Explique por que preciso clicar no botão confirmar"},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert "<<" not in body["reply"]
    assert "CLIENTE_99" not in body["reply"]
    assert "segurança" in body["reply"]


async def test_command_draft_summary_is_restored_and_tool_args_unmasked(
    auth_client,
    tenant_users,
    test_redis,
    monkeypatch,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    token = await _login(auth_client, owner)
    await _configure_groq(auth_client, token)
    phone = _phone()
    client = await _create_client(
        auth_client,
        token,
        full_name="Beatriz Nogueira",
        phone=phone,
    )
    service = await _create_service(auth_client, token)
    day = (
        datetime.now(ZoneInfo(settings.default_tenant_timezone)) + timedelta(days=2)
    ).date()
    captured: list[str] = []
    tool_returns: list[str] = []

    def model_function(messages: list[ModelMessage], _info: AgentInfo) -> ModelResponse:
        payload = _payload_text(messages)
        captured.append(payload)
        have_tool_return = any(
            isinstance(part, ToolReturnPart)
            for message in messages
            for part in getattr(message, "parts", [])
        )
        tokens = re.findall(r"<<[A-Z_]+_\d+>>", payload)
        client_token = next(
            token for token in tokens if token.startswith("<<PESSOA_")
        )
        if not have_tool_return:
            return ModelResponse(
                parts=[
                    ToolCallPart(
                        tool_name="criar_rascunho_agendamento",
                        args={
                            "cliente": client_token,
                            "servico": str(service["name"]),
                            "data_hora": f"{day.isoformat()} 15:00",
                        },
                        tool_call_id="call-draft",
                    )
                ]
            )
        for message in messages:
            for part in getattr(message, "parts", []):
                if isinstance(part, ToolReturnPart) and isinstance(part.content, str):
                    tool_returns.append(part.content)
        return ModelResponse(
            parts=[
                TextPart(
                    content=(
                        f"Rascunho de agendamento preparado para {client_token}."
                    )
                )
            ]
        )

    monkeypatch.setattr(
        "app.modules.ai.agent.build_chat_model",
        lambda tenant_settings, fallback=False: FunctionModel(model_function),
    )
    response = await auth_client.post(
        COMMAND,
        headers=_auth(token),
        json={
            "text": (
                f"Agende para Beatriz Nogueira, telefone {phone}, "
                f"servico {service['name']} em {day.strftime('%d/%m/%Y')} às 15h"
            )
        },
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert "Beatriz Nogueira" in body["reply"]
    assert "<<" not in body["reply"]
    assert len(body["drafts"]) == 1
    draft = body["drafts"][0]
    assert draft["kind"] == "schedule"
    assert "Beatriz Nogueira" in draft["summary"]
    assert "<<" not in draft["summary"]
    assert tool_returns
    for payload in captured:
        _assert_no_pii(payload, ("Beatriz Nogueira", phone))
    for returned in tool_returns:
        assert "Beatriz Nogueira" not in returned
        assert "<<" in returned
    stored_draft = await load_draft(
        test_redis,
        tenant_id=owner.tenant_id,
        draft_id=UUID(draft["id"]),
    )
    assert stored_draft is not None
    assert "Beatriz Nogueira" in stored_draft.summary
    assert stored_draft.payload["client_id"] == str(client["id"])
    raw_draft = await test_redis.get(
        f"tenant:{owner.tenant_id}:ai:draft:{draft['id']}"
    )
    assert raw_draft is not None
    assert "Beatriz Nogueira" not in raw_draft


async def test_whatsapp_payload_has_no_pii_restores_and_clears_vault(
    auth_client,
    tenant_users,
    test_redis,
    monkeypatch,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    token = await _login(auth_client, owner)
    await _configure_groq(auth_client, token)
    monkeypatch.setattr(settings, "ai_whatsapp_agent_enabled", False)
    phone = _phone()
    email = f"joana-{uuid4().hex[:6]}@example.com"
    await _create_client(
        auth_client,
        token,
        full_name="Joana Prado",
        phone=phone,
        email=email,
    )
    calls: list[dict[str, object]] = []

    async def fake_chat(**kwargs: object) -> str:
        calls.append(kwargs)
        return "Olá, <<CLIENTE_1>>! Tudo bem?"

    monkeypatch.setattr("app.modules.ai.llm.chat_completion", fake_chat)
    response = await auth_client.post(
        SIMULATE,
        headers=_auth(token),
        json={
            "phone": phone,
            "text": (
                f"Olá, meu nome é Joana Prado, CPF {CPF}, "
                f"telefone {phone}, email {email}."
            ),
        },
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["reply"] == "Olá, Joana Prado! Tudo bem?"
    assert calls
    messages = calls[0]["messages"]
    payload = str(messages)
    _assert_no_pii(
        payload,
        ("Joana Prado", phone, CPF, CPF_DIGITS, email),
    )
    assert "<<CLIENTE_1>>" in payload
    assert "<<CPF_1>>" in payload
    assert "<<TEL_1>>" in payload

    conversation_id = body["conversation_id"]
    key = vault_key(
        owner.tenant_id,
        scope="wa",
        session_id=str(conversation_id),
    )
    raw = await test_redis.get(key)
    assert raw is not None
    assert key.startswith(f"tenant:{owner.tenant_id}:ai:pii:")
    assert "Joana Prado" not in raw
    assert CPF not in raw
    assert email not in raw
    assert 0 < await test_redis.ttl(key) <= settings.ai_privacy_ttl_seconds

    closed = await auth_client.post(
        f"{CONVERSATIONS}/{conversation_id}/close",
        headers=_auth(token),
    )
    assert closed.status_code == 200, closed.text
    assert await test_redis.get(key) is None

    async def hallucinating_chat(**kwargs: object) -> str:
        return "Olá <<CLIENTE_99>>!"

    monkeypatch.setattr(
        "app.modules.ai.llm.chat_completion",
        hallucinating_chat,
    )
    fallback = await auth_client.post(
        SIMULATE,
        headers=_auth(token),
        json={"phone": phone, "text": "Olá"},
    )
    assert fallback.status_code == 200, fallback.text
    assert "<<" not in fallback.json()["reply"]
    assert "Joana Prado" not in fallback.json()["reply"]


async def test_whatsapp_requires_privacy_tokens_preserved_in_base(
    test_redis,
    monkeypatch,
) -> None:
    tenant_id = uuid4()
    conversation_id = uuid4()
    client = SimpleNamespace(
        full_name="Carlos Lima",
        phone="11988887777",
        email=None,
        address_zip=None,
        address_street=None,
        address_number=None,
        address_complement=None,
        address_neighborhood=None,
    )
    tenant_settings = SimpleNamespace(
        tenant_id=tenant_id,
        ai_provider="groq",
        ai_model=MODEL,
        ai_api_key_encrypted=encrypt_text("gsk_test"),
        agent_name="Sora",
        agent_tone="cordial",
        agent_knowledge=None,
        agent_cancellation_policy=None,
        agent_address_info=None,
        agent_upsell=None,
    )
    calls: list[str] = []

    async def omit_token(**kwargs: object) -> str:
        calls.append(str(kwargs))
        return "Olá, seu horário está confirmado."

    monkeypatch.setattr("app.modules.ai.llm.chat_completion", omit_token)
    rejected = await compose_reply(
        tenant_name="Clínica Teste",
        tenant_settings=tenant_settings,  # type: ignore[arg-type]
        intent="fallback",
        user_text="Sou Carlos Lima",
        base_reply="Olá Carlos Lima, seu horário está confirmado.",
        redis=test_redis,
        conversation_id=conversation_id,
        client=client,  # type: ignore[arg-type]
    )
    assert rejected is None
    assert calls
    _assert_no_pii(calls[0], ("Carlos Lima", "11988887777"))

    async def preserve_token(**kwargs: object) -> str:
        calls.append(str(kwargs))
        return "Olá <<CLIENTE_1>>, confirmado."

    monkeypatch.setattr("app.modules.ai.llm.chat_completion", preserve_token)
    accepted = await compose_reply(
        tenant_name="Clínica Teste",
        tenant_settings=tenant_settings,  # type: ignore[arg-type]
        intent="fallback",
        user_text="Sou Carlos Lima",
        base_reply="Olá Carlos Lima, seu horário está confirmado.",
        redis=test_redis,
        conversation_id=conversation_id,
        client=client,  # type: ignore[arg-type]
    )
    assert accepted == "Olá Carlos Lima, confirmado."
    _assert_no_pii(calls[-1], ("Carlos Lima", "11988887777"))


async def test_vault_is_isolated_between_tenants_in_redis(
    test_redis,
) -> None:
    tenant_a = uuid4()
    tenant_b = uuid4()
    vault_a = await PiiVault.load(
        test_redis,
        tenant_id=tenant_a,
        scope="command",
        session_id="user-1",
    )
    vault_a.register_known("Pessoa Secreta", PiiEntityType.CLIENT)
    vault_a.register_known(CPF, PiiEntityType.CPF)
    await vault_a.save()

    key = vault_key(tenant_a, scope="command", session_id="user-1")
    raw = await test_redis.get(key)
    assert raw is not None
    assert "Pessoa Secreta" not in raw
    assert CPF not in raw

    vault_b = await PiiVault.load(
        test_redis,
        tenant_id=tenant_b,
        scope="command",
        session_id="user-1",
    )
    assert not vault_b.has_entries
    assert vault_b.restore_text("<<CLIENTE_1>>") == "<<CLIENTE_1>>"
    assert vault_b.restore_and_validate("<<CLIENTE_1>>") is None

    # Mesmo copiando o valor bruto para a chave do tenant B, não decifra como B.
    b_key = vault_key(tenant_b, scope="command", session_id="user-1")
    await test_redis.set(b_key, raw, ex=60)
    vault_b2 = await PiiVault.load(
        test_redis,
        tenant_id=tenant_b,
        scope="command",
        session_id="user-1",
    )
    assert not vault_b2.has_entries


async def test_transcription_redaction_for_llm_uses_encrypted_vault(
    test_redis,
) -> None:
    tenant_id = uuid4()
    session_id = f"voice-{uuid4().hex[:6]}"
    text = f"Agendar Maria Silva, CPF {CPF}, telefone (11) 98888-7777 para amanhã."
    redacted = await redact_transcript_for_llm(
        test_redis,
        tenant_id=tenant_id,
        session_id=session_id,
        text=text,
        known_entities=[("Maria Silva", PiiEntityType.CLIENT)],
    )
    assert "Maria Silva" not in redacted
    assert CPF not in redacted
    assert "11988887777" not in redacted
    assert "<<CLIENTE_1>>" in redacted
    assert "<<CPF_1>>" in redacted
    assert "<<TEL_1>>" in redacted

    key = vault_key(
        tenant_id,
        scope="transcription",
        session_id=session_id,
    )
    raw = await test_redis.get(key)
    assert raw is not None
    assert "Maria Silva" not in raw
    assert CPF not in raw

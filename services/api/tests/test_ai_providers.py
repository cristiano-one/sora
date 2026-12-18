"""Testes da fábrica de modelos de IA e do retry de saída do agente."""

from datetime import date
from types import SimpleNamespace

import pytest
from app.modules.ai import agent as agent_module
from app.modules.ai.providers import (
    ChatModelOptions,
    _groq_model_settings,
    preferred_chat_models,
    supported_chat_providers,
)
from pydantic_ai.exceptions import ModelRequestRejectedError, ToolRetryError
from pydantic_ai.messages import RetryFeedbackPart, RetryInfo


def test_supported_providers_are_explicit() -> None:
    assert supported_chat_providers() == {"groq"}


def test_groq_gpt_oss_settings_hide_reasoning() -> None:
    settings = _groq_model_settings(
        "openai/gpt-oss-120b",
        ChatModelOptions(max_tokens=2000, temperature=0.2),
    )

    assert settings["max_tokens"] == 2000
    assert settings["extra_body"] == {"include_reasoning": False}
    assert settings["groq_reasoning_effort"] == "low"
    assert "thinking" not in settings


def test_groq_non_reasoning_settings_are_generic() -> None:
    settings = _groq_model_settings(
        "llama-3.3-70b-versatile",
        ChatModelOptions(max_tokens=2000, temperature=0.2),
    )

    assert settings["max_tokens"] == 2000
    assert "extra_body" not in settings
    assert "groq_reasoning_effort" not in settings


def test_preferred_models_are_provider_scoped() -> None:
    assert preferred_chat_models("groq")[0] == "openai/gpt-oss-120b"
    assert preferred_chat_models("openai") == ()


def _deps() -> SimpleNamespace:
    return SimpleNamespace(
        tenant_settings=SimpleNamespace(),
        today=date(2027, 2, 10),
        principal=SimpleNamespace(
            role=SimpleNamespace(value="OWNER"),
            tenant_id="tenant-test",
        ),
        drafts=[],
    )


@pytest.mark.parametrize(
    "error",
    [
        ToolRetryError(
            RetryFeedbackPart(
                content="resposta vazia",
                retry=RetryInfo(cause="no_output"),
            )
        ),
        ModelRequestRejectedError(
            "test-model",
            "Parsing failed. The model generated output that could not be parsed.",
        ),
    ],
)
async def test_run_command_agent_retries_recoverable_output_errors(
    monkeypatch,
    error: Exception,
) -> None:
    build_calls: list[bool] = []
    attempts = 0

    def fake_build_agent(
        *,
        tenant_settings: object,
        model: object = None,
        fallback: bool = False,
    ) -> object:
        build_calls.append(fallback)
        return object()

    async def fake_execute(agent, *, prompt, deps, message_history):  # type: ignore[no-untyped-def]
        nonlocal attempts
        attempts += 1
        if attempts == 1:
            deps.drafts.append("rascunho-da-primeira-tentativa")
            raise error
        deps.drafts.append("rascunho-da-segunda-tentativa")
        return SimpleNamespace(
            output="Resposta em texto",
            all_messages_json=lambda: b"[]",
        )

    monkeypatch.setattr(agent_module, "build_agent", fake_build_agent)
    monkeypatch.setattr(agent_module, "_execute_agent", fake_execute)

    reply, drafts, messages = await agent_module.run_command_agent(
        deps=_deps(),
        text="Qual a agenda de hoje?",
    )

    assert reply == "Resposta em texto"
    assert drafts == ["rascunho-da-segunda-tentativa"]
    assert messages == b"[]"
    assert build_calls == [False, True]


async def test_run_command_agent_does_not_retry_other_errors(monkeypatch) -> None:
    build_calls: list[bool] = []

    def fake_build_agent(
        *,
        tenant_settings: object,
        model: object = None,
        fallback: bool = False,
    ) -> object:
        build_calls.append(fallback)
        return object()

    async def fake_execute(agent, *, prompt, deps, message_history):  # type: ignore[no-untyped-def]
        raise RuntimeError("falha não recuperável")

    monkeypatch.setattr(agent_module, "build_agent", fake_build_agent)
    monkeypatch.setattr(agent_module, "_execute_agent", fake_execute)

    with pytest.raises(RuntimeError, match="não recuperável"):
        await agent_module.run_command_agent(
            deps=_deps(),
            text="Qual a agenda de hoje?",
        )

    assert build_calls == [False]


async def test_run_command_agent_loops_when_first_reply_is_inconclusive(
    monkeypatch,
) -> None:
    prompts: list[str] = []

    def fake_build_agent(
        *,
        tenant_settings: object,
        model: object = None,
        fallback: bool = False,
    ) -> object:
        return object()

    async def fake_execute(agent, *, prompt, deps, message_history):  # type: ignore[no-untyped-def]
        prompts.append(prompt)
        if len(prompts) == 1:
            return SimpleNamespace(
                output="Não foi possível confirmar.",
                usage=SimpleNamespace(
                    input_tokens=100,
                    cache_read_tokens=0,
                    output_tokens=10,
                    requests=1,
                    tool_calls=0,
                ),
                all_messages_json=lambda: b"[]",
            )
        return SimpleNamespace(
            output=(
                "Hoje você tem 3 agendamentos ativos, somando R$ 420,00 em "
                "serviços (comissão estimada de R$ 168,00)."
            ),
            usage=SimpleNamespace(
                input_tokens=200,
                cache_read_tokens=0,
                output_tokens=30,
                requests=2,
                tool_calls=1,
            ),
            all_messages_json=lambda: b"[]",
        )

    monkeypatch.setattr(agent_module, "build_agent", fake_build_agent)
    monkeypatch.setattr(agent_module, "_execute_agent", fake_execute)

    reply, drafts, _ = await agent_module.run_command_agent(
        deps=_deps(),
        text="Qual a soma total dos meus agendamentos de hoje?",
    )

    assert len(prompts) == 2
    assert "REINTERPRETAÇÃO GUIADA (TENTATIVA 2)" in prompts[1]
    assert "consultar_agenda" in prompts[1]
    assert "R$ 420,00" in reply
    assert drafts == []


async def test_run_command_agent_loops_when_data_query_skips_tools(
    monkeypatch,
) -> None:
    prompts: list[str] = []

    def fake_build_agent(
        *,
        tenant_settings: object,
        model: object = None,
        fallback: bool = False,
    ) -> object:
        return object()

    async def fake_execute(agent, *, prompt, deps, message_history):  # type: ignore[no-untyped-def]
        prompts.append(prompt)
        if len(prompts) == 1:
            return SimpleNamespace(
                output="Você tem alguns agendamentos hoje.",
                usage=SimpleNamespace(
                    input_tokens=100,
                    cache_read_tokens=0,
                    output_tokens=10,
                    requests=1,
                    tool_calls=0,
                ),
                all_messages_json=lambda: b"[]",
            )
        return SimpleNamespace(
            output="Seus agendamentos de hoje somam R$ 420,00.",
            usage=SimpleNamespace(
                input_tokens=180,
                cache_read_tokens=0,
                output_tokens=20,
                requests=2,
                tool_calls=1,
            ),
            all_messages_json=lambda: b"[]",
        )

    monkeypatch.setattr(agent_module, "build_agent", fake_build_agent)
    monkeypatch.setattr(agent_module, "_execute_agent", fake_execute)

    reply, _, _ = await agent_module.run_command_agent(
        deps=_deps(),
        text="Qual a soma total dos valores dos meus agendamentos de hoje?",
    )

    assert len(prompts) == 2
    assert "REINTERPRETAÇÃO GUIADA" in prompts[1]
    assert "R$ 420,00" in reply


async def test_run_command_agent_keeps_draft_when_reply_is_inconclusive(
    monkeypatch,
) -> None:
    prompts: list[str] = []

    def fake_build_agent(
        *,
        tenant_settings: object,
        model: object = None,
        fallback: bool = False,
    ) -> object:
        return object()

    async def fake_execute(agent, *, prompt, deps, message_history):  # type: ignore[no-untyped-def]
        prompts.append(prompt)
        deps.drafts.append(
            SimpleNamespace(
                summary="Agendar Profilaxia para Bruna Maria em 27/11/2026 às 14:00.",
            )
        )
        return SimpleNamespace(
            output="Não entendi o pedido.",
            usage=SimpleNamespace(
                input_tokens=100,
                cache_read_tokens=0,
                output_tokens=10,
                requests=2,
                tool_calls=1,
            ),
            all_messages_json=lambda: b"[]",
        )

    monkeypatch.setattr(agent_module, "build_agent", fake_build_agent)
    monkeypatch.setattr(agent_module, "_execute_agent", fake_execute)

    reply, drafts, _ = await agent_module.run_command_agent(
        deps=_deps(),
        text="Agende a Bruna Maria para hoje às 14h",
    )

    assert len(prompts) == 1
    assert len(drafts) == 1
    assert "Preparei a ação para você confirmar" in reply
    assert "Bruna Maria" in reply


async def test_run_command_agent_synthesizes_from_snapshot_if_still_inconclusive(
    monkeypatch,
) -> None:
    prompts: list[str] = []

    def fake_build_agent(
        *,
        tenant_settings: object,
        model: object = None,
        fallback: bool = False,
    ) -> object:
        return object()

    async def fake_execute(agent, *, prompt, deps, message_history):  # type: ignore[no-untyped-def]
        prompts.append(prompt)
        if len(prompts) < 3:
            return SimpleNamespace(
                output="Não entendi a sua pergunta.",
                usage=SimpleNamespace(
                    input_tokens=100,
                    cache_read_tokens=0,
                    output_tokens=10,
                    requests=1,
                    tool_calls=0,
                ),
                all_messages_json=lambda: b"[]",
            )
        return SimpleNamespace(
            output="Com base na sua agenda, hoje você tem 2 agendamentos somando R$ 300,00.",
            usage=SimpleNamespace(
                input_tokens=220,
                cache_read_tokens=0,
                output_tokens=25,
                requests=1,
                tool_calls=0,
            ),
            all_messages_json=lambda: b"[]",
        )

    async def fake_snapshot(deps: object, text: str) -> str:
        return (
            "Agenda de 10/02/2027 (você):\n"
            "Total: 2 agendamento(s) ativo(s) · soma dos serviços: R$ 300,00."
        )

    monkeypatch.setattr(agent_module, "build_agent", fake_build_agent)
    monkeypatch.setattr(agent_module, "_execute_agent", fake_execute)
    monkeypatch.setattr(agent_module, "_collect_context_snapshot", fake_snapshot)

    reply, _, _ = await agent_module.run_command_agent(
        deps=_deps(),
        text="Qual a soma total dos meus agendamentos de hoje?",
    )

    assert len(prompts) == 3
    assert "DADOS REAIS CONSULTADOS AUTOMATICAMENTE" in prompts[2]
    assert "R$ 300,00" in reply

"""Testes das escolhas numeradas, memória e períodos da Central de Comando."""

from datetime import date

from app.api.schemas.ai import AiCommandRequest
from app.modules.ai.commands import (
    _extract_last_options,
    _extract_period,
    _known_phones,
    _option_choice_number,
    _resolve_option_choice,
)
from pydantic_ai.messages import ModelRequest, ModelResponse, TextPart, UserPromptPart


def test_option_choice_number_accepts_natural_language() -> None:
    assert _option_choice_number("1") == 1
    assert _option_choice_number("opção 2") == 2
    assert _option_choice_number("eu escolho a opção 1") == 1
    assert _option_choice_number("a segunda") == 2
    assert _option_choice_number("quero a terceira") == 3
    assert _option_choice_number("o primeiro") == 1
    assert _option_choice_number("opcao 10") == 10
    assert _option_choice_number("11999999999") is None


def test_extract_options_and_resolve_choice() -> None:
    history = [
        ModelRequest(parts=[UserPromptPart(content="Meu telefone é 11 97777-6666")]),
        ModelResponse(
            parts=[
                TextPart(
                    content=(
                        "Encontrei mais de um cliente. Responda com o número:\n"
                        "1 - Maria (11999999999)\n"
                        "2 - João (11888888888)"
                    )
                )
            ]
        ),
    ]

    assert _extract_last_options(history) == {
        1: "Maria (11999999999)",
        2: "João (11888888888)",
    }
    resolved = _resolve_option_choice("eu escolho a opção 1", history)
    assert "SELEÇÃO DE OPÇÃO" in resolved
    assert "opção 1" in resolved
    assert "Maria (11999999999)" in resolved
    assert "não peça a escolha novamente" in resolved


def test_extract_options_with_markdown_and_emoji() -> None:
    history = [
        ModelResponse(
            parts=[
                TextPart(
                    content=(
                        "Escolha:\n"
                        "**1.** Maria (11999999999)\n"
                        "2️⃣ João (11888888888)"
                    )
                )
            ]
        )
    ]

    assert _extract_last_options(history) == {
        1: "Maria (11999999999)",
        2: "João (11888888888)",
    }


def test_resolve_option_uses_stored_memory() -> None:
    resolved = _resolve_option_choice("1", None, {1: "Maria (11999999999)"})
    assert "SELEÇÃO DE OPÇÃO" in resolved
    assert "Maria (11999999999)" in resolved


def test_known_phones_extracts_only_user_data() -> None:
    history = [
        ModelRequest(parts=[UserPromptPart(content="Meu telefone é 11 97777-6666")]),
        ModelResponse(
            parts=[TextPart(content="1 - Maria (11999999999)")]
        ),
    ]

    assert _known_phones(history, "meu contato é (11) 98888-7777") == [
        "11977776666",
        "11988887777",
    ]


def test_single_option_command_is_valid() -> None:
    request = AiCommandRequest(text="1")
    assert request.text == "1"


def test_extract_period_for_commission_queries() -> None:
    today = date(2026, 11, 29)

    assert _extract_period(today, "comissão deste mês") == (
        date(2026, 11, 1),
        date(2026, 11, 29),
    )
    assert _extract_period(today, "comissão do mês passado") == (
        date(2026, 10, 1),
        date(2026, 10, 31),
    )
    assert _extract_period(today, "comissão da semana passada") == (
        date(2026, 11, 16),
        date(2026, 11, 22),
    )
    assert _extract_period(today, "de 01/11/2026 a 15/11/2026") == (
        date(2026, 11, 1),
        date(2026, 11, 15),
    )
    assert _extract_period(today, "comissão de novembro") == (
        date(2026, 11, 1),
        date(2026, 11, 30),
    )
    assert _extract_period(today, "comissão de dezembro") == (
        date(2025, 12, 1),
        date(2025, 12, 31),
    )

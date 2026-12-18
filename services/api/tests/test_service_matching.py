"""Testes da resolução de serviços por nome (match exato x parcial)."""

from types import SimpleNamespace

from app.modules.ai.service_matching import (
    match_services_by_name,
    normalize_service_label,
)


def _services(*names: str) -> list[SimpleNamespace]:
    return [SimpleNamespace(name=name) for name in names]


def test_normalize_service_label_remove_acentos_e_espacos() -> None:
    assert normalize_service_label("  Pé   e MÃO ") == "pe e mao"


def test_match_exato_vence_substring_em_outro_servico() -> None:
    services = _services("Mão", "Pé e mão", "Massagem")

    result = match_services_by_name(
        services,
        "Mão",
        name_of=lambda item: item.name,
    )
    assert [item.name for item in result] == ["Mão"]

    result = match_services_by_name(
        services,
        "mao",
        name_of=lambda item: item.name,
    )
    assert [item.name for item in result] == ["Mão"]


def test_match_nome_completo_contido_na_frase() -> None:
    services = _services("Mão", "Pé e mão", "Massagem")

    result = match_services_by_name(
        services,
        "Mão apenas",
        name_of=lambda item: item.name,
    )
    assert [item.name for item in result] == ["Mão"]

    result = match_services_by_name(
        services,
        "Pé e mão, por favor",
        name_of=lambda item: item.name,
    )
    assert [item.name for item in result] == ["Pé e mão"]


def test_busca_parcial_mantem_ambiguidade_real() -> None:
    services = _services("Limpeza de pele", "Limpeza simples")

    result = match_services_by_name(
        services,
        "limpeza",
        name_of=lambda item: item.name,
    )
    assert [item.name for item in result] == [
        "Limpeza de pele",
        "Limpeza simples",
    ]


def test_match_sem_resultado_ou_termo_vazio() -> None:
    services = _services("Mão", "Pé e mão")

    assert (
        match_services_by_name(
            services,
            "cabelo",
            name_of=lambda item: item.name,
        )
        == []
    )
    assert (
        match_services_by_name(
            services,
            "   ",
            name_of=lambda item: item.name,
        )
        == []
    )

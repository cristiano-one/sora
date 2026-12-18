"""Resolução de serviços por nome com prioridade para correspondência exata.

Evita que um serviço cujo nome é prefixo/substring de outro (ex.: "Mão" e
"Pé e mão") torne o termo "Mão" ambíguo.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Callable, Sequence


def normalize_service_label(value: str) -> str:
    """Remove acentos, normaliza caixa e espaços para comparação."""
    decomposed = unicodedata.normalize("NFKD", value)
    ascii_value = "".join(
        char for char in decomposed if not unicodedata.combining(char)
    )
    return re.sub(r"\s+", " ", ascii_value.lower()).strip()


def match_services_by_name[T](
    services: Sequence[T],
    term: str,
    *,
    name_of: Callable[[T], str],
) -> list[T]:
    """Filtra serviços ativos por nome, priorizando correspondência exata.

    Ordem de prioridade:
    1. nome normalizado igual ao termo;
    2. nome completo contido no termo (ex.: "Mão apenas" → "Mão"),
       escolhendo o mais longo em caso de múltiplos;
    3. termo contido no nome (busca parcial).
    """
    normalized = normalize_service_label(term)
    if not normalized:
        return []
    paired = [
        (service, normalize_service_label(name_of(service)))
        for service in services
    ]
    exact = [service for service, name in paired if name == normalized]
    if exact:
        return exact

    contained_names = [
        (service, name)
        for service, name in paired
        if name and name in normalized
    ]
    if contained_names:
        longest = max(len(name) for _, name in contained_names)
        return [
            service
            for service, name in contained_names
            if len(name) == longest
        ]

    return [service for service, name in paired if normalized in name]

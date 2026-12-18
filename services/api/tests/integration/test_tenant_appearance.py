"""Tema do tenant acessível a qualquer usuário autenticado (sem dados sensíveis)."""

from typing import Any

import pytest
from app.models import UserRole

pytestmark = [pytest.mark.security, pytest.mark.integration]

LOGIN = "/api/v1/auth/login"
APPEARANCE = "/api/v1/tenants/appearance"
SETTINGS = "/api/v1/tenants/settings"


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def _login(auth_client: Any, user: Any) -> str:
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


async def test_appearance_is_safe_for_collaborator(
    auth_client,
    tenant_users,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    owner_token = await _login(auth_client, owner)
    collaborator_token = await _login(auth_client, collaborator)

    updated = await auth_client.patch(
        SETTINGS,
        headers=_auth(owner_token),
        json={"theme_primary_color": "#0ea5e9", "locale": "en-US"},
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["locale"] == "en-US"

    response = await auth_client.get(
        APPEARANCE,
        headers=_auth(collaborator_token),
    )
    assert response.status_code == 200, response.text
    assert response.json() == {
        "theme_primary_color": "#0ea5e9",
        "locale": "en-US",
    }

    invalid_locale = await auth_client.patch(
        SETTINGS,
        headers=_auth(owner_token),
        json={"locale": "fr-FR"},
    )
    assert invalid_locale.status_code == 422


async def test_appearance_requires_authentication(auth_client) -> None:
    response = await auth_client.get(APPEARANCE)
    assert response.status_code == 401

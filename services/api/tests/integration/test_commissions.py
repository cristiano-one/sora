"""Regras de comissão: precedência, snapshot e RBAC."""

from datetime import datetime, time, timedelta
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from app.models import UserRole

pytestmark = [pytest.mark.security, pytest.mark.integration]

TZ = ZoneInfo("America/Sao_Paulo")
TODAY = datetime.now(TZ).date()
APPT_DAY = TODAY + timedelta(days=1)
LOGIN = "/api/v1/auth/login"
SERVICES = "/api/v1/services"
CLIENTS = "/api/v1/clients"
APPOINTMENTS = "/api/v1/appointments"
COMMISSION_RULES = "/api/v1/commission-rules"
COMMISSIONS = "/api/v1/finance/commissions"
INVENTORY = "/api/v1/inventory"
SALES = "/api/v1/sales"
ACCOUNTS = "/api/v1/finance/accounts"
USERS = "/api/v1/users"
SETTINGS = "/api/v1/tenants/settings"


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _at(hour: int = 10) -> datetime:
    return datetime.combine(APPT_DAY, time(hour), tzinfo=TZ)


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


async def _service(
    auth_client,
    token: str,
    *,
    commission_percentage: str | None = None,
) -> dict:
    payload: dict[str, object] = {
        "name": f"Serviço Comissão {uuid4().hex[:6]}",
        "duration_minutes": 60,
        "buffer_minutes": 0,
        "price": "200.00",
        "cost": "20.00",
    }
    if commission_percentage is not None:
        payload["commission_percentage"] = commission_percentage
    response = await auth_client.post(
        SERVICES,
        headers=_auth(token),
        json=payload,
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _client(auth_client, token: str) -> dict:
    response = await auth_client.post(
        CLIENTS,
        headers=_auth(token),
        json={
            "full_name": f"Cliente Comissão {uuid4().hex[:6]}",
            "phone": f"119{uuid4().int % 10**8:08d}",
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _appointment(
    auth_client,
    token: str,
    *,
    client_id: str,
    service_id: str,
    collaborator_id: str,
) -> dict:
    response = await auth_client.post(
        APPOINTMENTS,
        headers=_auth(token),
        json={
            "client_id": client_id,
            "service_id": service_id,
            "collaborator_id": collaborator_id,
            "starts_at": _at(10).isoformat(),
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _rule(
    auth_client,
    token: str,
    *,
    user_id: str,
    service_id: str | None = None,
    inventory_item_id: str | None = None,
    percentage: str | None,
    fixed: str | None = None,
    base: str = "GROSS",
) -> dict:
    response = await auth_client.put(
        COMMISSION_RULES,
        headers=_auth(token),
        json={
            "target_type": "SERVICE" if service_id else "PRODUCT",
            "service_id": service_id,
            "inventory_item_id": inventory_item_id,
            "user_id": user_id,
            "percentage": percentage,
            "fixed": fixed,
            "base": base,
            "is_active": True,
        },
    )
    assert response.status_code == 200, response.text
    return response.json()


async def test_specific_rule_wins_and_commission_is_snapshotted(
    auth_client,
    tenant_users,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, owner)
    service = await _service(auth_client, token)
    client = await _client(auth_client, token)
    appointment = await _appointment(
        auth_client,
        token,
        client_id=client["id"],
        service_id=service["id"],
        collaborator_id=str(collaborator.user_id),
    )

    rule = await _rule(
        auth_client,
        token,
        user_id=str(collaborator.user_id),
        service_id=service["id"],
        percentage="10.00",
        base="NET",
    )
    assert rule["percentage"] == "10.00"

    completed = await auth_client.patch(
        f"{APPOINTMENTS}/{appointment['id']}",
        headers=_auth(token),
        json={"status": "COMPLETED"},
    )
    assert completed.status_code == 200, completed.text

    # O profissional tem 40% + R$ 5 fixo; a regra específica (10% NET) vence.
    commissions = await auth_client.get(
        COMMISSIONS,
        headers=_auth(token),
        params={
            "from_date": APPT_DAY.isoformat(),
            "to_date": APPT_DAY.isoformat(),
        },
    )
    assert commissions.status_code == 200, commissions.text
    data = commissions.json()
    assert data["total"] == "18.00"
    assert data["items"][0]["completed_appointments"] == 1
    assert data["items"][0]["employment_type"] == "EMPLOYEE"


async def test_service_default_wins_over_professional_default(
    auth_client,
    tenant_users,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, owner)
    service = await _service(
        auth_client,
        token,
        commission_percentage="20.00",
    )
    client = await _client(auth_client, token)
    appointment = await _appointment(
        auth_client,
        token,
        client_id=client["id"],
        service_id=service["id"],
        collaborator_id=str(collaborator.user_id),
    )
    completed = await auth_client.patch(
        f"{APPOINTMENTS}/{appointment['id']}",
        headers=_auth(token),
        json={"status": "COMPLETED"},
    )
    assert completed.status_code == 200, completed.text

    # 20% do serviço vence os 40% + R$ 5 do profissional: 200 * 20% = 40.
    commissions = await auth_client.get(
        COMMISSIONS,
        headers=_auth(token),
        params={
            "from_date": APPT_DAY.isoformat(),
            "to_date": APPT_DAY.isoformat(),
        },
    )
    assert commissions.status_code == 200, commissions.text
    assert commissions.json()["total"] == "40.00"


async def test_product_rule_is_applied_to_sale_item(
    auth_client,
    tenant_users,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, owner)
    enabled = await auth_client.patch(
        f"{USERS}/{collaborator.user_id}",
        headers=_auth(token),
        json={"can_earn_product_commission": True},
    )
    assert enabled.status_code == 200, enabled.text
    service = await _service(auth_client, token)
    client = await _client(auth_client, token)
    appointment = await _appointment(
        auth_client,
        token,
        client_id=client["id"],
        service_id=service["id"],
        collaborator_id=str(collaborator.user_id),
    )
    product = await auth_client.post(
        INVENTORY,
        headers=_auth(token),
        json={
            "name": f"Produto Comissão {uuid4().hex[:6]}",
            "unit": "un",
            "quantity": "10",
            "min_quantity": "1",
            "unit_cost": "30.00",
        },
    )
    assert product.status_code == 201, product.text
    product_body = product.json()
    await _rule(
        auth_client,
        token,
        user_id=str(collaborator.user_id),
        service_id=service["id"],
        percentage="10.00",
        base="NET",
    )
    await _rule(
        auth_client,
        token,
        user_id=str(collaborator.user_id),
        inventory_item_id=product_body["id"],
        percentage="10.00",
        base="NET",
    )

    account = await auth_client.post(
        ACCOUNTS,
        headers=_auth(token),
        json={
            "name": f"Caixa Comissão {uuid4().hex[:5]}",
            "type": "CASH",
            "initial_balance": "0.00",
        },
    )
    assert account.status_code == 201, account.text
    sale = await auth_client.post(
        f"{SALES}/from-appointment/{appointment['id']}",
        headers=_auth(token),
    )
    assert sale.status_code == 200, sale.text
    sale_body = sale.json()
    added = await auth_client.post(
        f"{SALES}/{sale_body['id']}/items",
        headers=_auth(token),
        json={
            "category": "PRODUCT",
            "inventory_item_id": product_body["id"],
            "description": "Produto comissionado",
            "quantity": 1,
            "unit_price": "100.00",
            "cost": "30.00",
        },
    )
    assert added.status_code == 201, added.text
    closed = await auth_client.post(
        f"{SALES}/{sale_body['id']}/close",
        headers=_auth(token),
        json={
            "payment_method": "PIX",
            "account_id": account.json()["id"],
        },
    )
    assert closed.status_code == 200, closed.text

    commissions = await auth_client.get(
        COMMISSIONS,
        headers=_auth(token),
        params={
            "from_date": TODAY.isoformat(),
            "to_date": APPT_DAY.isoformat(),
        },
    )
    assert commissions.status_code == 200, commissions.text
    data = commissions.json()
    # Serviço: (200 - 20) * 10% = 18; produto: (100 - 30) * 10% = 7.
    assert data["total"] == "25.00"
    assert data["items"][0]["completed_appointments"] == 1
    assert data["items"][0]["completed_sales"] == 1


async def test_company_default_is_used_when_professional_has_none(
    auth_client,
    tenant_users,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    token = await _login(auth_client, owner)
    suffix = uuid4().hex[:6]
    collaborator = await auth_client.post(
        USERS,
        headers=_auth(token),
        json={
            "full_name": f"Sem Padrão {suffix}",
            "email": f"sem-padrao-{suffix}@example.com",
            "password": "senha-forte-123",
            "role": "COLLABORATOR",
        },
    )
    assert collaborator.status_code == 201, collaborator.text
    collaborator_id = collaborator.json()["id"]

    settings = await auth_client.patch(
        SETTINGS,
        headers=_auth(token),
        json={
            "default_commission_percentage": "15.00",
            "default_commission_base": "GROSS",
        },
    )
    assert settings.status_code == 200, settings.text

    service = await _service(auth_client, token)
    client = await _client(auth_client, token)
    appointment = await _appointment(
        auth_client,
        token,
        client_id=client["id"],
        service_id=service["id"],
        collaborator_id=collaborator_id,
    )
    completed = await auth_client.patch(
        f"{APPOINTMENTS}/{appointment['id']}",
        headers=_auth(token),
        json={"status": "COMPLETED"},
    )
    assert completed.status_code == 200, completed.text

    commissions = await auth_client.get(
        COMMISSIONS,
        headers=_auth(token),
        params={
            "from_date": APPT_DAY.isoformat(),
            "to_date": APPT_DAY.isoformat(),
        },
    )
    assert commissions.status_code == 200, commissions.text
    assert commissions.json()["total"] == "30.00"


async def test_commission_rule_is_isolated_between_tenants(
    auth_client,
    auth_user,
    tenant_users,
) -> None:
    other_owner = tenant_users.users[UserRole.OWNER]
    other_token = await _login(auth_client, other_owner)
    other_service = await _service(auth_client, other_token)

    token = await _login(auth_client, auth_user)
    response = await auth_client.put(
        COMMISSION_RULES,
        headers=_auth(token),
        json={
            "target_type": "SERVICE",
            "service_id": other_service["id"],
            "user_id": str(auth_user.user_id),
            "percentage": "10.00",
            "base": "GROSS",
        },
    )
    assert response.status_code == 404

    listing = await auth_client.get(
        COMMISSION_RULES,
        headers=_auth(token),
        params={"service_id": other_service["id"]},
    )
    assert listing.status_code == 200
    assert listing.json() == []


async def test_collaborator_cannot_manage_rules(
    auth_client,
    tenant_users,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    owner_token = await _login(auth_client, owner)
    collaborator_token = await _login(auth_client, collaborator)
    service = await _service(auth_client, owner_token)

    response = await auth_client.get(
        COMMISSION_RULES,
        headers=_auth(collaborator_token),
    )
    assert response.status_code == 403

    response = await auth_client.put(
        COMMISSION_RULES,
        headers=_auth(collaborator_token),
        json={
            "target_type": "SERVICE",
            "service_id": service["id"],
            "user_id": str(collaborator.user_id),
            "percentage": "10.00",
            "base": "GROSS",
        },
    )
    assert response.status_code == 403

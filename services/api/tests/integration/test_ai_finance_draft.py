"""Testes de integração da tool financeira de despesa com rascunho e RBAC."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from types import SimpleNamespace
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

import pytest
from app.core.auth.dependencies import Principal
from app.core.config import settings
from app.db.rls import set_tenant_context
from app.models import AuditLog, FinancialEntry, UserRole
from app.modules.ai.agent import AgentDeps, criar_rascunho_despesa
from app.modules.ai.commands import (
    AiCommandDraftNotFoundError,
    confirm_draft,
)
from app.modules.ai.drafts import DraftKind, load_draft
from redis.asyncio import Redis
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

pytestmark = [pytest.mark.security, pytest.mark.integration]

LOGIN = "/api/v1/auth/login"
ACCOUNTS = "/api/v1/finance/accounts"
ENTRIES = "/api/v1/finance/entries"
COMMAND_CONFIRM = "/api/v1/ai/command/confirm"
TZ = ZoneInfo(settings.default_tenant_timezone)


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _principal(user) -> Principal:
    now = datetime.now(UTC)
    return Principal(
        user_id=user.user_id,
        tenant_id=user.tenant_id,
        role=user.role,
        jti="test-jti",
        issued_at=now,
        expires_at=now + timedelta(hours=1),
    )


def _deps(
    session: AsyncSession,
    redis: Redis,
    principal: Principal,
    *,
    today: date | None = None,
) -> AgentDeps:
    return AgentDeps(
        session=session,
        redis=redis,
        principal=principal,
        tenant=None,  # type: ignore[arg-type]
        tenant_settings=None,  # type: ignore[arg-type]
        today=today or datetime.now(TZ).date(),
    )


def _ctx(deps: AgentDeps) -> SimpleNamespace:
    return SimpleNamespace(deps=deps)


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


async def _create_account(auth_client, token: str) -> dict[str, object]:
    response = await auth_client.post(
        ACCOUNTS,
        headers=_auth(token),
        json={
            "name": f"Caixa {uuid4().hex[:6]}",
            "type": "CASH",
            "initial_balance": "100.00",
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


async def test_owner_expense_draft_confirm_audit_and_idempotency(
    auth_client,
    tenant_users,
    app_session,
    test_redis,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    token = await _login(auth_client, owner)
    account = await _create_account(auth_client, token)
    await set_tenant_context(app_session, owner.tenant_id)

    before = await auth_client.get(ENTRIES, headers=_auth(token))
    assert before.status_code == 200
    assert before.json() == []

    deps = _deps(app_session, test_redis, _principal(owner))
    result = await criar_rascunho_despesa(
        _ctx(deps),
        valor="120,50",
        descricao="Material de limpeza",
        categoria="SUPPLIES",
        data="2027-02-10",
        conta=str(account["name"]),
    )
    assert "Rascunho criado" in result
    assert "R$ 120,50" in result
    assert len(deps.drafts) == 1
    draft = deps.drafts[0]
    assert draft.kind == DraftKind.EXPENSE

    stored = await load_draft(
        test_redis,
        tenant_id=owner.tenant_id,
        draft_id=draft.id,
    )
    assert stored is not None
    assert stored.kind == DraftKind.EXPENSE
    assert stored.payload["amount"] == "120.50"
    assert stored.payload["category"] == "SUPPLIES"
    assert stored.user_id == owner.user_id
    assert await test_redis.exists(f"tenant:{owner.tenant_id}:ai:draft:{draft.id}")

    still_empty = await auth_client.get(ENTRIES, headers=_auth(token))
    assert still_empty.status_code == 200
    assert still_empty.json() == []

    confirmed = await auth_client.post(
        COMMAND_CONFIRM,
        headers=_auth(token),
        json={"draft_id": str(draft.id)},
    )
    assert confirmed.status_code == 200, confirmed.text
    body = confirmed.json()
    assert body["kind"] == "expense"
    assert body["message"] == "Despesa lançada com sucesso."
    assert body["expense_category"] == "SUPPLIES"
    assert Decimal(str(body["expense_amount"])) == Decimal("120.50")
    assert body["expense_status"] == "PAID"
    assert body["expense_competence_date"] == "2027-02-10"
    assert body["expense_cash_date"] == "2027-02-10"
    assert body["expense_description"] == "Material de limpeza"
    entry_id = UUID(str(body["expense_id"]))

    entries = await auth_client.get(ENTRIES, headers=_auth(token))
    assert entries.status_code == 200
    payload = entries.json()
    assert len(payload) == 1
    entry = payload[0]
    assert UUID(str(entry["id"])) == entry_id
    assert entry["type"] == "EXPENSE"
    assert entry["category"] == "SUPPLIES"
    assert entry["description"] == "Material de limpeza"
    assert Decimal(str(entry["amount"])) == Decimal("120.50")
    assert entry["status"] == "PAID"
    assert entry["competence_date"] == "2027-02-10"
    assert entry["cash_date"] == "2027-02-10"

    assert (
        await load_draft(
            test_redis,
            tenant_id=owner.tenant_id,
            draft_id=draft.id,
        )
        is None
    )

    duplicate = await auth_client.post(
        COMMAND_CONFIRM,
        headers=_auth(token),
        json={"draft_id": str(draft.id)},
    )
    assert duplicate.status_code == 404
    after = await auth_client.get(ENTRIES, headers=_auth(token))
    assert len(after.json()) == 1

    await app_session.rollback()
    await set_tenant_context(app_session, owner.tenant_id)
    audit_rows = list(
        (
            await app_session.scalars(
                select(AuditLog).where(AuditLog.action == "ai.command.confirm")
            )
        ).all()
    )
    assert len(audit_rows) == 1
    audit = audit_rows[0]
    assert audit.actor_user_id == owner.user_id
    assert audit.actor_role == "OWNER"
    assert audit.resource_type == "financial_entry"
    assert audit.resource_id == str(entry_id)
    assert audit.details is not None
    assert audit.details["draft_id"] == str(draft.id)
    assert audit.details["kind"] == "expense"
    assert audit.details["category"] == "SUPPLIES"
    assert audit.details["role"] == "OWNER"

    await app_session.rollback()
    await set_tenant_context(app_session, owner.tenant_id)
    count = await app_session.scalar(
        select(func.count(FinancialEntry.id))
    )
    assert int(count or 0) == 1


async def test_expense_tool_rbac_and_safe_validation(
    auth_client,
    tenant_users,
    app_session,
    test_redis,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    admin = tenant_users.users[UserRole.ADMIN]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, owner)
    account = await _create_account(auth_client, token)
    admin_token = await _login(auth_client, admin)
    await set_tenant_context(app_session, owner.tenant_id)

    collab_deps = _deps(
        app_session,
        test_redis,
        _principal(collaborator),
        today=datetime.now(TZ).date(),
    )
    denied = await criar_rascunho_despesa(
        _ctx(collab_deps),
        valor="10,00",
        descricao="Café",
        categoria="OTHER_EXPENSE",
        conta=str(account["name"]),
    )
    assert "não tem permissão" in denied
    assert collab_deps.drafts == []

    today = datetime.now(TZ).date()
    admin_deps = _deps(
        app_session,
        test_redis,
        _principal(admin),
        today=today,
    )
    pending = await criar_rascunho_despesa(
        _ctx(admin_deps),
        valor="25,00",
        descricao="Material",
        categoria="SUPPLIES",
        data=today.isoformat(),
        status="pendente",
        conta=str(account["name"]),
    )
    assert "ADMIN só pode lançar" in pending
    assert admin_deps.drafts == []

    tomorrow = await criar_rascunho_despesa(
        _ctx(admin_deps),
        valor="25,00",
        descricao="Material",
        categoria="SUPPLIES",
        data=(today + timedelta(days=1)).isoformat(),
        conta=str(account["name"]),
    )
    assert "ADMIN só pode lançar" in tomorrow
    assert admin_deps.drafts == []

    allowed = await criar_rascunho_despesa(
        _ctx(admin_deps),
        valor="25,00",
        descricao="Material",
        categoria="SUPPLIES",
        data=today.isoformat(),
        conta=str(account["name"]),
    )
    assert "Rascunho criado" in allowed
    assert len(admin_deps.drafts) == 1
    confirmed = await auth_client.post(
        COMMAND_CONFIRM,
        headers=_auth(admin_token),
        json={"draft_id": str(admin_deps.drafts[0].id)},
    )
    assert confirmed.status_code == 200, confirmed.text
    assert confirmed.json()["kind"] == "expense"
    assert confirmed.json()["expense_status"] == "PAID"

    owner_deps = _deps(
        app_session,
        test_redis,
        _principal(owner),
        today=today,
    )
    for kwargs, expected in (
        ({"valor": "0", "descricao": "Teste", "categoria": "SUPPLIES"}, "maior que zero"),
        ({"valor": "12,345", "descricao": "Teste", "categoria": "SUPPLIES"}, "2 casas"),
        ({"valor": "10,00", "descricao": "Teste", "categoria": "NAO_EXISTE"}, "Categoria"),
        (
            {
                "valor": "10,00",
                "descricao": "Teste",
                "categoria": "SUPPLIES",
                "conta": "Conta inexistente",
            },
            "não encontrada",
        ),
    ):
        reply = await criar_rascunho_despesa(_ctx(owner_deps), **kwargs)
        assert expected in reply
    assert owner_deps.drafts == []


async def test_expense_draft_is_isolated_between_tenants(
    auth_client,
    tenant_users,
    auth_user,
    app_session,
    test_redis,
) -> None:
    owner_a = tenant_users.users[UserRole.OWNER]
    token_a = await _login(auth_client, owner_a)
    account_a = await _create_account(auth_client, token_a)
    await set_tenant_context(app_session, owner_a.tenant_id)
    deps = _deps(app_session, test_redis, _principal(owner_a))
    result = await criar_rascunho_despesa(
        _ctx(deps),
        valor="30,00",
        descricao="Produto",
        categoria="SUPPLIES",
        data="2027-02-10",
        conta=str(account_a["name"]),
    )
    assert "Rascunho criado" in result
    draft_id = deps.drafts[0].id

    token_b = await _login(auth_client, auth_user)
    other = await auth_client.post(
        COMMAND_CONFIRM,
        headers=_auth(token_b),
        json={"draft_id": str(draft_id)},
    )
    assert other.status_code == 404

    assert (
        await load_draft(
            test_redis,
            tenant_id=auth_user.tenant_id,
            draft_id=draft_id,
        )
        is None
    )
    assert (
        await load_draft(
            test_redis,
            tenant_id=owner_a.tenant_id,
            draft_id=draft_id,
        )
        is not None
    )

    with pytest.raises(AiCommandDraftNotFoundError):
        await confirm_draft(
            app_session,
            test_redis,
            principal=_principal(auth_user),
            draft_id=draft_id,
        )

    entries_b = await auth_client.get(ENTRIES, headers=_auth(token_b))
    assert entries_b.status_code == 200
    assert entries_b.json() == []

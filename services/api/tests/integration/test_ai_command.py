"""Testes da Central de Comando da SORA IA (PydanticAI + rascunhos)."""

from datetime import UTC, date, datetime, time, timedelta
from types import SimpleNamespace
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

import pytest
from app.core.auth.dependencies import Principal
from app.core.config import settings
from app.db.rls import set_tenant_context
from app.models import AppointmentStatus, TenantSettings, UserRole
from app.modules.ai.agent import (
    AgentDeps,
    build_agent,
    consultar_agenda,
    consultar_atendimentos_cliente,
    consultar_caixa,
    consultar_disponibilidade,
    consultar_meus_horarios_livres,
    contar_aniversariantes,
    criar_rascunho_agendamento,
    criar_rascunho_cancelamento,
    criar_rascunho_reagendamento,
    ranking_comissoes,
    relatorio_atendimentos,
    resumo_do_dia,
    resumo_financeiro,
)
from app.modules.ai.commands import (
    AiCommandDraftForbiddenError,
    _load_history,
    _load_history_summary,
    _save_history,
    _try_fast_command,
    confirm_draft,
)
from app.modules.ai.drafts import load_draft
from pydantic_ai.exceptions import ModelNotFoundError, ModelRateLimitError
from pydantic_ai.messages import (
    ModelMessagesTypeAdapter,
    ModelRequest,
    ModelResponse,
    TextPart,
    UserPromptPart,
)
from pydantic_ai.models.test import TestModel
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession

pytestmark = [pytest.mark.security, pytest.mark.integration]

TZ = ZoneInfo("America/Sao_Paulo")
DAY = date(2027, 2, 10)
LOGIN = "/api/v1/auth/login"
USERS = "/api/v1/users"
SERVICES = "/api/v1/services"
CLIENTS = "/api/v1/clients"
APPOINTMENTS = "/api/v1/appointments"
FINANCE_ACCOUNTS = "/api/v1/finance/accounts"
FINANCE_ENTRIES = "/api/v1/finance/entries"
COMMAND = "/api/v1/ai/command"
COMMAND_CONFIRM = "/api/v1/ai/command/confirm"
SETTINGS = "/api/v1/tenants/settings"


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _fixture_name(user) -> str:
    return f"User {user.role.value}"


def _at(hour: int, minute: int = 0) -> datetime:
    return datetime.combine(DAY, time(hour, minute), tzinfo=TZ).astimezone(UTC)


def _phone() -> str:
    return f"119{uuid4().int % 10**8:08d}"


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
) -> AgentDeps:
    return AgentDeps(
        session=session,
        redis=redis,
        principal=principal,
        tenant=None,  # type: ignore[arg-type]
        tenant_settings=None,  # type: ignore[arg-type]
        today=DAY,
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


async def _create_collaborator(auth_client, token: str) -> dict[str, object]:
    suffix = uuid4().hex[:8]
    response = await auth_client.post(
        USERS,
        headers=_auth(token),
        json={
            "full_name": f"Colaborador {suffix}",
            "email": f"colab-{suffix}@example.com",
            "password": "senha-forte-123",
            "role": "COLLABORATOR",
            "commission_percentage": "40.00",
            "commission_base": "GROSS",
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
            "buffer_minutes": 10,
            "price": "120.00",
            "cost": "20.00",
            "requires_deposit": False,
            "show_average_price": True,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _create_client(
    auth_client,
    token: str,
    *,
    birth_date: str | None = None,
) -> dict[str, object]:
    suffix = uuid4().hex[:8]
    response = await auth_client.post(
        CLIENTS,
        headers=_auth(token),
        json={
            "full_name": f"Cliente {suffix}",
            "phone": _phone(),
            "email": f"cliente-{suffix}@example.com",
            "birth_date": birth_date,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _create_appointment(
    auth_client,
    token: str,
    *,
    client_id: object,
    service_id: object,
    collaborator_id: object,
    starts_at: datetime,
) -> dict[str, object]:
    response = await auth_client.post(
        APPOINTMENTS,
        headers=_auth(token),
        json={
            "client_id": str(client_id),
            "service_id": str(service_id),
            "collaborator_id": str(collaborator_id),
            "starts_at": starts_at.isoformat(),
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _set_appointment_status(
    auth_client,
    token: str,
    appointment_id: object,
    status: str,
) -> dict[str, object]:
    response = await auth_client.patch(
        f"{APPOINTMENTS}/{appointment_id}",
        headers=_auth(token),
        json={"status": status},
    )
    assert response.status_code == 200, response.text
    return response.json()


async def _complete_appointment(
    auth_client,
    token: str,
    appointment_id: object,
) -> dict[str, object]:
    return await _set_appointment_status(
        auth_client,
        token,
        appointment_id,
        "COMPLETED",
    )


async def _create_account(
    auth_client,
    token: str,
) -> dict[str, object]:
    response = await auth_client.post(
        FINANCE_ACCOUNTS,
        headers=_auth(token),
        json={
            "name": f"Caixa {uuid4().hex[:6]}",
            "type": "CASH",
            "initial_balance": "0.00",
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _create_finance_entry(
    auth_client,
    token: str,
    *,
    account_id: object,
    entry_type: str,
    category: str,
    amount: str,
    cash_date: str,
) -> dict[str, object]:
    response = await auth_client.post(
        FINANCE_ENTRIES,
        headers=_auth(token),
        json={
            "account_id": account_id,
            "type": entry_type,
            "category": category,
            "description": f"Lançamento {uuid4().hex[:6]}",
            "amount": amount,
            "competence_date": cash_date,
            "cash_date": cash_date,
            "status": "PAID",
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


async def test_agent_agenda_respects_collaborator_scope(
    auth_client,
    tenant_users,
    app_session,
    test_redis,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    primary = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, owner)
    second = await _create_collaborator(auth_client, token)
    service = await _create_service(auth_client, token)
    own_client = await _create_client(auth_client, token)
    other_client = await _create_client(auth_client, token)

    await _create_appointment(
        auth_client,
        token,
        client_id=own_client["id"],
        service_id=service["id"],
        collaborator_id=primary.user_id,
        starts_at=_at(10),
    )
    await _create_appointment(
        auth_client,
        token,
        client_id=other_client["id"],
        service_id=service["id"],
        collaborator_id=second["id"],
        starts_at=_at(11),
    )

    await set_tenant_context(app_session, owner.tenant_id)

    collaborator_text = await consultar_agenda(
        _ctx(_deps(app_session, test_redis, _principal(primary))),
        data=DAY.isoformat(),
    )
    assert own_client["full_name"] in collaborator_text
    assert other_client["full_name"] not in collaborator_text
    assert "1 agendamento(s) ativo(s)" in collaborator_text
    assert "soma dos serviços: R$ 120,00" in collaborator_text
    assert "comissão estimada: R$ 48,00" in collaborator_text

    owner_text = await consultar_agenda(
        _ctx(_deps(app_session, test_redis, _principal(owner))),
        data=DAY.isoformat(),
    )
    assert own_client["full_name"] in owner_text
    assert other_client["full_name"] in owner_text
    assert "2 agendamento(s) ativo(s)" in owner_text
    assert "soma dos serviços: R$ 240,00" in owner_text
    assert "comissão estimada" not in owner_text

    day_summary = await resumo_do_dia(
        _ctx(_deps(app_session, test_redis, _principal(owner))),
        data=DAY.isoformat(),
    )
    assert "\n\n" in day_summary


async def test_collaborator_availability_ignores_other_professionals(
    auth_client,
    tenant_users,
    app_session,
    test_redis,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    primary = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, owner)
    second = await _create_collaborator(auth_client, token)
    service = await _create_service(auth_client, token)
    client = await _create_client(auth_client, token)

    await _create_appointment(
        auth_client,
        token,
        client_id=client["id"],
        service_id=service["id"],
        collaborator_id=second["id"],
        starts_at=_at(15),
    )
    await set_tenant_context(app_session, owner.tenant_id)

    deps = _deps(app_session, test_redis, _principal(primary))
    availability = await consultar_disponibilidade(
        _ctx(deps),
        servico=str(service["name"]),
        data=DAY.isoformat(),
    )
    assert "15:00" in availability

    result = await criar_rascunho_agendamento(
        _ctx(deps),
        cliente=str(client["full_name"]),
        servico=str(service["name"]),
        data_hora=f"{DAY.isoformat()} 15:00",
        colaborador=str(second["full_name"]),
    )
    assert "Rascunho criado" in result

    appointment = await confirm_draft(
        app_session,
        test_redis,
        principal=_principal(primary),
        draft_id=deps.drafts[0].id,
    )
    assert appointment.collaborator_id == primary.user_id
    assert appointment.starts_at == _at(15)


async def test_agent_financial_scope_by_role(
    auth_client,
    tenant_users,
    app_session,
    test_redis,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    admin = tenant_users.users[UserRole.ADMIN]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    await set_tenant_context(app_session, owner.tenant_id)

    admin_text = await resumo_financeiro(
        _ctx(_deps(app_session, test_redis, _principal(admin))),
    )
    assert "Fluxo de caixa" in admin_text
    assert "lucro líquido" not in admin_text
    assert "Saldo em contas" not in admin_text
    assert "\n\n" in admin_text

    owner_text = await resumo_financeiro(
        _ctx(_deps(app_session, test_redis, _principal(owner))),
    )
    assert "lucro líquido" in owner_text
    assert "Saldo em contas" in owner_text
    assert "\n\n" in owner_text

    collaborator_text = await resumo_financeiro(
        _ctx(_deps(app_session, test_redis, _principal(collaborator))),
    )
    assert "comissões" in collaborator_text
    assert "Fluxo de caixa" not in collaborator_text


async def test_agent_cash_flow_and_commission_ranking(
    auth_client,
    tenant_users,
    app_session,
    test_redis,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, owner)
    account = await _create_account(auth_client, token)
    await _create_finance_entry(
        auth_client,
        token,
        account_id=account["id"],
        entry_type="INCOME",
        category="SERVICE",
        amount="100.00",
        cash_date=DAY.isoformat(),
    )
    await _create_finance_entry(
        auth_client,
        token,
        account_id=account["id"],
        entry_type="EXPENSE",
        category="SUPPLIES",
        amount="20.00",
        cash_date=DAY.isoformat(),
    )
    service = await _create_service(auth_client, token)
    client = await _create_client(auth_client, token)
    appointment = await _create_appointment(
        auth_client,
        token,
        client_id=client["id"],
        service_id=service["id"],
        collaborator_id=collaborator.user_id,
        starts_at=_at(10),
    )
    await _complete_appointment(auth_client, token, appointment["id"])

    await set_tenant_context(app_session, owner.tenant_id)
    owner_ctx = _ctx(_deps(app_session, test_redis, _principal(owner)))

    cash = await consultar_caixa(
        owner_ctx,
        data_inicio=DAY.isoformat(),
        data_fim=DAY.isoformat(),
    )
    assert "entradas R$ 100,00" in cash
    assert "saídas R$ 20,00" in cash

    ranking = await ranking_comissoes(
        owner_ctx,
        data_inicio=DAY.isoformat(),
        data_fim=DAY.isoformat(),
    )
    assert _fixture_name(collaborator) in ranking
    assert "R$ 48,00" in ranking
    assert "1 atendimento" in ranking

    collaborator_deps = _deps(
        app_session,
        test_redis,
        _principal(collaborator),
    )
    collaborator_ctx = _ctx(collaborator_deps)
    own = await ranking_comissoes(
        collaborator_ctx,
        data_inicio=DAY.isoformat(),
        data_fim=DAY.isoformat(),
    )
    assert "Sua comissão" in own
    assert "R$ 48,00" in own

    fast_financial = await _try_fast_command(
        collaborator_deps,
        "Quanto entrou hoje em caixa?",
    )
    assert fast_financial is not None
    assert "Sua comissão" in fast_financial
    assert "R$ 48,00" in fast_financial
    assert "entradas" not in fast_financial

    own_month = await _try_fast_command(
        collaborator_deps,
        "Quanto tenho pra receber de comissões este mês?",
    )
    assert own_month is not None
    assert "R$ 48,00" in own_month
    assert "01/02/2027" in own_month
    assert "10/02/2027" in own_month

    custom_period = await _try_fast_command(
        collaborator_deps,
        "Minha comissão de 01/02/2027 a 10/02/2027",
    )
    assert custom_period is not None
    assert "R$ 48,00" in custom_period

    last_month = await _try_fast_command(
        collaborator_deps,
        "Quanto de comissão fiz no mês passado?",
    )
    assert last_month is not None
    assert "Nenhuma comissão apurada" in last_month

    denied = await consultar_caixa(
        collaborator_ctx,
        data_inicio=DAY.isoformat(),
        data_fim=DAY.isoformat(),
    )
    assert "Você não tem acesso ao caixa da clínica" in denied
    assert "Sua comissão" in denied
    assert "R$ 48,00" in denied
    assert "entradas R$ 100,00" not in denied
    assert "saídas R$ 20,00" not in denied

    admin = tenant_users.users[UserRole.ADMIN]
    admin_ctx = _ctx(_deps(app_session, test_redis, _principal(admin)))
    admin_cash = await consultar_caixa(
        admin_ctx,
        data_inicio=DAY.isoformat(),
        data_fim=DAY.isoformat(),
    )
    assert "entradas R$ 100,00" in admin_cash
    assert "saídas R$ 20,00" in admin_cash


async def test_agent_client_attendance_and_birthdays(
    auth_client,
    tenant_users,
    app_session,
    test_redis,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, owner)
    second = await _create_collaborator(auth_client, token)
    service = await _create_service(auth_client, token)
    client = await _create_client(
        auth_client,
        token,
        birth_date=date(1990, DAY.month, DAY.day).isoformat(),
    )
    appointment = await _create_appointment(
        auth_client,
        token,
        client_id=client["id"],
        service_id=service["id"],
        collaborator_id=collaborator.user_id,
        starts_at=_at(14),
    )
    await _complete_appointment(auth_client, token, appointment["id"])

    await set_tenant_context(app_session, owner.tenant_id)
    owner_ctx = _ctx(_deps(app_session, test_redis, _principal(owner)))

    birthdays = await contar_aniversariantes(
        owner_ctx,
        data=DAY.isoformat(),
    )
    assert "1 aniversariante" in birthdays
    assert client["full_name"] in birthdays

    attendance = await consultar_atendimentos_cliente(
        owner_ctx,
        cliente=str(client["full_name"]),
    )
    assert _fixture_name(collaborator) in attendance
    assert service["name"] in attendance
    assert "concluído" in attendance

    second_ctx = _ctx(
        _deps(
            app_session,
            test_redis,
            _principal(
                SimpleNamespace(
                    user_id=UUID(str(second["id"])),
                    tenant_id=owner.tenant_id,
                    role=UserRole.COLLABORATOR,
                )
            ),
        )
    )
    hidden = await consultar_atendimentos_cliente(
        second_ctx,
        cliente=str(client["full_name"]),
    )
    assert "Não encontrei atendimentos" in hidden
    assert _fixture_name(collaborator) not in hidden


async def test_agent_attendance_report_by_professional(
    auth_client,
    tenant_users,
    app_session,
    test_redis,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, owner)
    second = await _create_collaborator(auth_client, token)
    service = await _create_service(auth_client, token)
    first_client = await _create_client(auth_client, token)
    second_client = await _create_client(auth_client, token)

    completed = await _create_appointment(
        auth_client,
        token,
        client_id=first_client["id"],
        service_id=service["id"],
        collaborator_id=collaborator.user_id,
        starts_at=_at(10),
    )
    await _complete_appointment(auth_client, token, completed["id"])
    no_show = await _create_appointment(
        auth_client,
        token,
        client_id=second_client["id"],
        service_id=service["id"],
        collaborator_id=second["id"],
        starts_at=_at(11),
    )
    await _set_appointment_status(
        auth_client,
        token,
        no_show["id"],
        "NO_SHOW",
    )

    await set_tenant_context(app_session, owner.tenant_id)
    owner_ctx = _ctx(_deps(app_session, test_redis, _principal(owner)))
    report = await relatorio_atendimentos(
        owner_ctx,
        data_inicio=DAY.isoformat(),
        data_fim=DAY.isoformat(),
    )
    assert "2 no total" in report
    assert "1 concluído" in report
    assert "1 faltou" in report
    assert _fixture_name(collaborator) in report
    assert second["full_name"] in report
    assert "Receita dos concluídos" in report

    collaborator_ctx = _ctx(_deps(app_session, test_redis, _principal(collaborator)))
    own_report = await relatorio_atendimentos(
        collaborator_ctx,
        data_inicio=DAY.isoformat(),
        data_fim=DAY.isoformat(),
    )
    assert "1 no total" in own_report
    assert "Receita dos concluídos" not in own_report
    assert _fixture_name(collaborator) not in own_report
    assert second["full_name"] not in own_report


async def test_agent_schedule_draft_and_confirm(
    auth_client,
    tenant_users,
    app_session,
    test_redis,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, owner)
    service = await _create_service(auth_client, token)
    client = await _create_client(auth_client, token)
    await set_tenant_context(app_session, owner.tenant_id)

    deps = _deps(app_session, test_redis, _principal(owner))
    result = await criar_rascunho_agendamento(
        _ctx(deps),
        cliente=str(client["full_name"]),
        servico=str(service["name"]),
        data_hora=f"{DAY.isoformat()} 14:00",
        colaborador="User COLLABORATOR",
    )
    assert "Rascunho criado" in result
    assert len(deps.drafts) == 1

    appointment = await confirm_draft(
        app_session,
        test_redis,
        principal=_principal(owner),
        draft_id=deps.drafts[0].id,
    )
    assert appointment.status == AppointmentStatus.SCHEDULED
    assert appointment.client_id == UUID(str(client["id"]))
    assert appointment.collaborator_id == collaborator.user_id
    assert appointment.starts_at == _at(14)

    assert (
        await load_draft(
            test_redis,
            tenant_id=owner.tenant_id,
            draft_id=deps.drafts[0].id,
        )
        is None
    )


async def test_collaborator_can_reschedule_own_appointment(
    auth_client,
    tenant_users,
    app_session,
    test_redis,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, owner)
    service = await _create_service(auth_client, token)
    client = await _create_client(auth_client, token)
    await _create_appointment(
        auth_client,
        token,
        client_id=client["id"],
        service_id=service["id"],
        collaborator_id=collaborator.user_id,
        starts_at=_at(10),
    )
    await set_tenant_context(app_session, owner.tenant_id)

    deps = _deps(app_session, test_redis, _principal(collaborator))
    result = await criar_rascunho_reagendamento(
        _ctx(deps),
        cliente=str(client["full_name"]),
        nova_data_hora=f"{DAY.isoformat()} 12:00",
        data_hora_atual=f"{DAY.isoformat()} 10:00",
    )
    assert "Rascunho criado" in result

    updated = await confirm_draft(
        app_session,
        test_redis,
        principal=_principal(collaborator),
        draft_id=deps.drafts[0].id,
    )
    assert updated.starts_at == _at(12)
    assert updated.collaborator_id == collaborator.user_id


async def test_agent_schedule_asks_for_service_when_missing(
    auth_client,
    tenant_users,
    app_session,
    test_redis,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    await set_tenant_context(app_session, owner.tenant_id)
    deps = _deps(app_session, test_redis, _principal(owner))

    result = await criar_rascunho_agendamento(
        _ctx(deps),
        cliente="Lúcia",
        data_hora=f"{DAY.isoformat()} 18:00",
    )

    assert "Qual serviço" in result
    assert "Serviços disponíveis" in result
    assert deps.drafts == []


async def test_agent_schedule_asks_for_phone_when_client_is_new(
    auth_client,
    tenant_users,
    app_session,
    test_redis,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    token = await _login(auth_client, owner)
    service = await _create_service(auth_client, token)
    await set_tenant_context(app_session, owner.tenant_id)
    deps = _deps(app_session, test_redis, _principal(owner))

    result = await criar_rascunho_agendamento(
        _ctx(deps),
        cliente="Lúcia Inexistente",
        servico=str(service["name"]),
        data_hora=f"{DAY.isoformat()} 18:00",
    )

    assert "telefone" in result.lower()
    assert deps.drafts == []


async def test_agent_schedule_new_client_and_confirm(
    auth_client,
    tenant_users,
    app_session,
    test_redis,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, owner)
    service = await _create_service(auth_client, token)
    await set_tenant_context(app_session, owner.tenant_id)
    deps = _deps(app_session, test_redis, _principal(owner))

    result = await criar_rascunho_agendamento(
        _ctx(deps),
        cliente="Lúcia Nova",
        telefone="11988887777",
        servico=str(service["name"]),
        data_hora=f"{DAY.isoformat()} 18:00",
        colaborador="User COLLABORATOR",
    )
    assert "Cadastrar Lúcia Nova" in result
    assert len(deps.drafts) == 1

    appointment = await confirm_draft(
        app_session,
        test_redis,
        principal=_principal(owner),
        draft_id=deps.drafts[0].id,
    )
    assert appointment.starts_at == _at(18)
    assert appointment.collaborator_id == collaborator.user_id

    clients = await auth_client.get(CLIENTS, headers=_auth(token))
    assert clients.status_code == 200
    registered = [item for item in clients.json() if item["full_name"] == "Lúcia Nova"]
    assert len(registered) == 1
    assert registered[0]["phone"] == "11988887777"


async def test_agent_schedule_does_not_overlap_next_appointment(
    auth_client,
    tenant_users,
    app_session,
    test_redis,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, owner)
    service = await _create_service(auth_client, token)
    client = await _create_client(auth_client, token)
    await _create_appointment(
        auth_client,
        token,
        client_id=client["id"],
        service_id=service["id"],
        collaborator_id=collaborator.user_id,
        starts_at=_at(18, 30),
    )
    await set_tenant_context(app_session, owner.tenant_id)
    deps = _deps(app_session, test_redis, _principal(owner))

    result = await criar_rascunho_agendamento(
        _ctx(deps),
        cliente=str(client["full_name"]),
        servico=str(service["name"]),
        data_hora=f"{DAY.isoformat()} 18:00",
        colaborador="User COLLABORATOR",
    )

    assert "ocupado" in result.lower()
    assert deps.drafts == []


async def test_agent_cancel_draft_and_confirm(
    auth_client,
    tenant_users,
    app_session,
    test_redis,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, owner)
    service = await _create_service(auth_client, token)
    client = await _create_client(auth_client, token)
    appointment = await _create_appointment(
        auth_client,
        token,
        client_id=client["id"],
        service_id=service["id"],
        collaborator_id=collaborator.user_id,
        starts_at=_at(15),
    )
    await set_tenant_context(app_session, owner.tenant_id)

    deps = _deps(app_session, test_redis, _principal(owner))
    result = await criar_rascunho_cancelamento(
        _ctx(deps),
        cliente=str(client["full_name"]),
        data_hora=f"{DAY.isoformat()} 15:00",
    )
    assert "Rascunho criado" in result
    assert len(deps.drafts) == 1

    cancelled = await confirm_draft(
        app_session,
        test_redis,
        principal=_principal(owner),
        draft_id=deps.drafts[0].id,
    )
    assert cancelled.id == UUID(str(appointment["id"]))
    assert cancelled.status == AppointmentStatus.CANCELLED


async def test_agent_draft_is_bound_to_the_creator(
    auth_client,
    tenant_users,
    app_session,
    test_redis,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    admin = tenant_users.users[UserRole.ADMIN]
    token = await _login(auth_client, owner)
    service = await _create_service(auth_client, token)
    client = await _create_client(auth_client, token)
    await set_tenant_context(app_session, owner.tenant_id)

    deps = _deps(app_session, test_redis, _principal(owner))
    result = await criar_rascunho_agendamento(
        _ctx(deps),
        cliente=str(client["full_name"]),
        servico=str(service["name"]),
        data_hora=f"{DAY.isoformat()} 16:00",
        colaborador="User COLLABORATOR",
    )
    assert "Rascunho criado" in result, result

    with pytest.raises(AiCommandDraftForbiddenError):
        await confirm_draft(
            app_session,
            test_redis,
            principal=_principal(admin),
            draft_id=deps.drafts[0].id,
        )


async def test_agent_loop_executes_a_tool(
    auth_client,
    tenant_users,
    app_session,
    test_redis,
) -> None:
    """Prova que o loop PydanticAI executa a tool com deps reais (sem rede)."""
    owner = tenant_users.users[UserRole.OWNER]
    await set_tenant_context(app_session, owner.tenant_id)
    deps = _deps(app_session, test_redis, _principal(owner))
    agent = build_agent(
        tenant_settings=TenantSettings(
            tenant_id=owner.tenant_id,
            ai_provider="groq",
            ai_model="test-model",
        ),
        model=TestModel(
            call_tools=["consultar_agenda"],
            custom_output_text="agenda consultada",
        ),
    )

    result = await agent.run("Qual a agenda de hoje?", deps=deps)

    assert result.output == "agenda consultada"


async def test_command_maps_missing_model_to_actionable_error(
    auth_client,
    tenant_users,
    monkeypatch,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    token = await _login(auth_client, owner)
    saved = await auth_client.patch(
        SETTINGS,
        headers=_auth(token),
        json={
            "ai_provider": "groq",
            "ai_model": "modelo-inexistente",
            "ai_api_key": "gsk_test_key",
        },
    )
    assert saved.status_code == 200, saved.text

    async def fake_run(**kwargs: object) -> tuple[str, list[object]]:
        raise ModelNotFoundError("modelo-inexistente", "model not found")

    async def fake_list_chat_models(tenant_settings: object) -> list[str]:
        return []

    monkeypatch.setattr(
        "app.modules.ai.commands.run_command_agent",
        fake_run,
    )
    monkeypatch.setattr(
        "app.modules.ai.commands.list_chat_models",
        fake_list_chat_models,
    )

    response = await auth_client.post(
        COMMAND,
        headers=_auth(token),
        json={"text": "Agende a cliente Lúcia amanhã às 18h"},
    )

    assert response.status_code == 409
    detail = response.json()["detail"]
    assert "modelo-inexistente" in detail
    assert "Atualizar modelos" in detail


async def test_command_falls_back_to_available_model(
    auth_client,
    tenant_users,
    monkeypatch,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    token = await _login(auth_client, owner)
    saved = await auth_client.patch(
        SETTINGS,
        headers=_auth(token),
        json={
            "ai_provider": "groq",
            "ai_model": "modelo-inexistente",
            "ai_api_key": "gsk_test_key",
        },
    )
    assert saved.status_code == 200, saved.text
    calls: list[str] = []
    messages_json = ModelMessagesTypeAdapter.dump_json(
        [
            ModelRequest(parts=[UserPromptPart(content="Qual a agenda?")]),
            ModelResponse(parts=[TextPart(content="Agenda consultada.")]),
        ]
    )

    async def fake_run(**kwargs: object) -> tuple[str, list[object], bytes]:
        deps = kwargs["deps"]
        model = deps.tenant_settings.ai_model  # type: ignore[attr-defined]
        calls.append(model)
        if model == "modelo-inexistente":
            raise ModelNotFoundError("modelo-inexistente", "model not found")
        return "Agenda consultada.", [], messages_json

    async def fake_list_chat_models(tenant_settings: object) -> list[str]:
        return [
            "openai/gpt-oss-120b",
            "llama-3.1-8b-instant",
            "whisper-large-v3-turbo",
        ]

    monkeypatch.setattr(
        "app.modules.ai.commands.run_command_agent",
        fake_run,
    )
    monkeypatch.setattr(
        "app.modules.ai.commands.list_chat_models",
        fake_list_chat_models,
    )

    response = await auth_client.post(
        COMMAND,
        headers=_auth(token),
        json={"text": "Agende a cliente Lúcia amanhã às 18h"},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert "Agenda consultada." in body["reply"]
    assert "openai/gpt-oss-120b" in body["reply"]
    assert "modelo anterior" in body["reply"]
    assert calls == ["modelo-inexistente", "openai/gpt-oss-120b"]

    settings = await auth_client.get(SETTINGS, headers=_auth(token))
    assert settings.status_code == 200
    assert settings.json()["ai_model"] == "openai/gpt-oss-120b"


async def test_command_uses_temporary_fallback_on_rate_limit(
    auth_client,
    tenant_users,
    monkeypatch,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    token = await _login(auth_client, owner)
    saved = await auth_client.patch(
        SETTINGS,
        headers=_auth(token),
        json={
            "ai_provider": "groq",
            "ai_model": "openai/gpt-oss-120b",
            "ai_fallback_model": "openai/gpt-oss-20b",
            "ai_api_key": "gsk_test_key",
        },
    )
    assert saved.status_code == 200, saved.text
    calls: list[str] = []
    messages_json = ModelMessagesTypeAdapter.dump_json(
        [
            ModelRequest(parts=[UserPromptPart(content="Qual a agenda?")]),
            ModelResponse(parts=[TextPart(content="Agenda consultada.")]),
        ]
    )

    async def fake_run(**kwargs: object) -> tuple[str, list[object], bytes]:
        deps = kwargs["deps"]
        model = deps.tenant_settings.ai_model  # type: ignore[attr-defined]
        calls.append(model)
        if model == "openai/gpt-oss-120b":
            raise ModelRateLimitError(
                "openai/gpt-oss-120b",
                "Rate limit reached. Please try again in 42s.",
                retry_after=42,
            )
        return "Resposta com modelo reserva.", [], messages_json

    async def fake_list_chat_models(tenant_settings: object) -> list[str]:
        return [
            "openai/gpt-oss-120b",
            "openai/gpt-oss-20b",
            "whisper-large-v3-turbo",
        ]

    monkeypatch.setattr(
        "app.modules.ai.commands.run_command_agent",
        fake_run,
    )
    monkeypatch.setattr(
        "app.modules.ai.commands.list_chat_models",
        fake_list_chat_models,
    )

    response = await auth_client.post(
        COMMAND,
        headers=_auth(token),
        json={"text": "Agende a cliente Lúcia amanhã às 18h"},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert "Resposta com modelo reserva." in body["reply"]
    assert "openai/gpt-oss-20b" in body["reply"]
    assert "temporariamente" in body["reply"]
    assert "42s" in body["reply"]
    assert calls == ["openai/gpt-oss-120b", "openai/gpt-oss-20b"]

    settings = await auth_client.get(SETTINGS, headers=_auth(token))
    assert settings.status_code == 200
    assert settings.json()["ai_model"] == "openai/gpt-oss-120b"
    assert settings.json()["ai_fallback_model"] == "openai/gpt-oss-20b"


async def test_command_rate_limit_without_fallback_returns_429(
    auth_client,
    tenant_users,
    monkeypatch,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    token = await _login(auth_client, owner)
    saved = await auth_client.patch(
        SETTINGS,
        headers=_auth(token),
        json={
            "ai_provider": "groq",
            "ai_model": "openai/gpt-oss-120b",
            "ai_api_key": "gsk_test_key",
        },
    )
    assert saved.status_code == 200, saved.text

    async def fake_run(**kwargs: object) -> tuple[str, list[object], bytes]:
        raise ModelRateLimitError(
            "openai/gpt-oss-120b",
            "Rate limit reached. Please try again in 9m12s.",
            retry_after=552,
        )

    async def fake_list_chat_models(tenant_settings: object) -> list[str]:
        return ["openai/gpt-oss-120b", "whisper-large-v3-turbo"]

    monkeypatch.setattr(
        "app.modules.ai.commands.run_command_agent",
        fake_run,
    )
    monkeypatch.setattr(
        "app.modules.ai.commands.list_chat_models",
        fake_list_chat_models,
    )

    response = await auth_client.post(
        COMMAND,
        headers=_auth(token),
        json={"text": "Agende a cliente Lúcia amanhã às 18h"},
    )
    assert response.status_code == 429
    detail = response.json()["detail"]
    assert "limite diário" in detail
    assert "9m12s" in detail


async def test_agent_lists_own_free_slots(
    auth_client,
    tenant_users,
    app_session,
    test_redis,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, owner)
    service = await _create_service(auth_client, token)
    client = await _create_client(auth_client, token)
    await _create_appointment(
        auth_client,
        token,
        client_id=client["id"],
        service_id=service["id"],
        collaborator_id=collaborator.user_id,
        starts_at=_at(10),
    )
    await set_tenant_context(app_session, owner.tenant_id)
    deps = _deps(app_session, test_redis, _principal(collaborator))

    result = await consultar_meus_horarios_livres(
        _ctx(deps),
        data=DAY.isoformat(),
    )
    assert "08:00-10:00" in result
    assert "11:10-19:00" in result

    with_service = await consultar_meus_horarios_livres(
        _ctx(deps),
        data=DAY.isoformat(),
        servico=str(service["name"]),
    )
    assert "08:30" in with_service
    assert "09:00" not in with_service


async def test_command_keeps_history_per_conversation(
    auth_client,
    tenant_users,
    monkeypatch,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    token = await _login(auth_client, owner)
    saved = await auth_client.patch(
        SETTINGS,
        headers=_auth(token),
        json={
            "ai_provider": "groq",
            "ai_model": "openai/gpt-oss-120b",
            "ai_api_key": "gsk_test_key",
        },
    )
    assert saved.status_code == 200, saved.text
    messages_json = ModelMessagesTypeAdapter.dump_json(
        [
            ModelRequest(parts=[UserPromptPart(content="Qual a agenda?")]),
            ModelResponse(parts=[TextPart(content="Agenda consultada.")]),
        ]
    )
    history_lengths: list[int] = []

    async def fake_run(**kwargs: object) -> tuple[str, list[object], bytes]:
        history = kwargs.get("message_history")
        history_lengths.append(len(history or []))  # type: ignore[arg-type]
        return "Resposta.", [], messages_json

    monkeypatch.setattr(
        "app.modules.ai.commands.run_command_agent",
        fake_run,
    )

    first = await auth_client.post(
        COMMAND,
        headers=_auth(token),
        json={"text": "Agende a cliente Lúcia amanhã às 18h"},
    )
    assert first.status_code == 200, first.text
    conversation_id = first.json()["conversation_id"]

    second = await auth_client.post(
        COMMAND,
        headers=_auth(token),
        json={
            "text": "E amanhã?",
            "conversation_id": conversation_id,
        },
    )
    assert second.status_code == 200, second.text
    assert second.json()["conversation_id"] == conversation_id
    assert history_lengths == [0, 2]

    other = await auth_client.post(
        COMMAND,
        headers=_auth(token),
        json={
            "text": "Nova conversa",
            "conversation_id": str(uuid4()),
        },
    )
    assert other.status_code == 200, other.text
    assert history_lengths[-1] == 0


async def test_history_is_trimmed_with_summary(
    tenant_users,
    test_redis,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    conversation_id = uuid4()
    messages = []
    for index in range(7):
        messages.append(
            ModelRequest(
                parts=[
                    UserPromptPart(
                        content=(f"Hoje é sexta-feira, 2027-02-10. Pedido: pergunta {index}")
                    )
                ]
            )
        )
        messages.append(ModelResponse(parts=[TextPart(content=f"resposta {index}")]))

    await _save_history(
        test_redis,
        tenant_id=owner.tenant_id,
        user_id=owner.user_id,
        conversation_id=conversation_id,
        messages_json=ModelMessagesTypeAdapter.dump_json(messages),
    )

    history = await _load_history(
        test_redis,
        tenant_id=owner.tenant_id,
        user_id=owner.user_id,
        conversation_id=conversation_id,
    )
    summary = await _load_history_summary(
        test_redis,
        tenant_id=owner.tenant_id,
        user_id=owner.user_id,
        conversation_id=conversation_id,
    )

    assert history is not None
    assert len(history) <= settings.ai_command_history_recent_messages
    assert summary is not None
    assert "pergunta 0" in summary
    assert "pergunta 1" in summary
    recent_replies = [
        part.content
        for message in history
        if isinstance(message, ModelResponse)
        for part in message.parts
        if isinstance(part, TextPart)
    ]
    assert any("resposta 6" in reply for reply in recent_replies)


async def test_basic_questions_use_fast_path(
    auth_client,
    tenant_users,
    app_session,
    test_redis,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    token = await _login(auth_client, owner)
    saved = await auth_client.patch(
        SETTINGS,
        headers=_auth(token),
        json={
            "ai_provider": "groq",
            "ai_model": "openai/gpt-oss-120b",
            "ai_api_key": "gsk_test_key",
        },
    )
    assert saved.status_code == 200, saved.text
    service = await _create_service(auth_client, token)
    day_label = DAY.strftime("%d/%m/%Y")

    reported_phrase = await auth_client.post(
        COMMAND,
        headers=_auth(token),
        json={"text": "Me mostre os horários livres da agenda hoje"},
    )
    assert reported_phrase.status_code == 200, reported_phrase.text
    assert (
        "Seus horários livres" in reported_phrase.json()["reply"]
        or "Você não tem horários livres" in reported_phrase.json()["reply"]
    )

    free_slots = await auth_client.post(
        COMMAND,
        headers=_auth(token),
        json={"text": f"Me mostre os horários livres da agenda em {day_label}"},
    )
    assert free_slots.status_code == 200, free_slots.text
    assert "Seus horários livres" in free_slots.json()["reply"]
    assert day_label in free_slots.json()["reply"]

    client = await _create_client(auth_client, token)
    await _create_appointment(
        auth_client,
        token,
        client_id=client["id"],
        service_id=service["id"],
        collaborator_id=owner.user_id,
        starts_at=_at(10),
    )

    agenda = await auth_client.post(
        COMMAND,
        headers=_auth(token),
        json={"text": f"Qual a agenda de {day_label}?"},
    )
    assert agenda.status_code == 200, agenda.text
    assert f"Agenda de {day_label}" in agenda.json()["reply"]
    assert client["full_name"] in agenda.json()["reply"]

    summary = await auth_client.post(
        COMMAND,
        headers=_auth(token),
        json={"text": f"Resumo do dia {day_label}"},
    )
    assert summary.status_code == 200, summary.text
    assert f"Resumo de {day_label}" in summary.json()["reply"]
    assert client["full_name"] in summary.json()["reply"]

    services = await auth_client.post(
        COMMAND,
        headers=_auth(token),
        json={"text": "Quais serviços vocês oferecem?"},
    )
    assert services.status_code == 200, services.text
    assert service["name"] in services.json()["reply"]

    professionals = await auth_client.post(
        COMMAND,
        headers=_auth(token),
        json={"text": "Quais profissionais atendem?"},
    )
    assert professionals.status_code == 200, professionals.text
    assert "Profissionais:" in professionals.json()["reply"]
    assert "User COLLABORATOR" in professionals.json()["reply"]

    await set_tenant_context(app_session, owner.tenant_id)
    deps = _deps(app_session, test_redis, _principal(owner))
    today_scope = [
        ("Me mostre os horários livres da agenda hoje", "Seus horários livres"),
        ("Qual a agenda de hoje?", f"Agenda de {day_label}"),
        ("O que tenho hoje?", client["full_name"]),
        ("Resumo do dia", f"Resumo de {day_label}"),
        ("Como está o dia?", f"Resumo de {day_label}"),
        ("Quais são meus horários livres amanhã?", "Seus horários livres"),
        ("Quais serviços vocês oferecem?", str(service["name"])),
        ("Quem atende?", "Profissionais:"),
        ("Quais atendimentos de hoje?", f"Agenda de {day_label}"),
        ("Quanto entrou hoje?", f"Caixa de {day_label}"),
        ("Quanto faturei hoje?", "Fluxo de caixa"),
        ("Quanto entrou hoje em caixa?", f"Caixa de {day_label}"),
        ("Quem teve mais comissão hoje?", "Nenhuma comissão apurada"),
        ("Quantas aniversariantes tenho hoje?", "Nenhum cliente aniversariante"),
        (
            "Relatório dos atendimentos de hoje",
            f"Relatório de atendimentos de {day_label}",
        ),
    ]
    for question, expected in today_scope:
        reply = await _try_fast_command(deps, question)
        assert reply is not None, question
        assert expected in reply, f"{question} -> {reply}"

    assert (
        await _try_fast_command(
            deps,
            f"Quem atendeu a {client['full_name']}?",
        )
        is None
    )

    assert (
        await _try_fast_command(
            deps,
            "Agende a Lúcia para amanhã às 18h",
        )
        is None
    )

    for analytical_question in (
        "Qual a soma total dos meus agendamentos de hoje?",
        "Qual a soma total dos valores dos meus agendamentos de hoje?",
        "a agenda que eu tenho marcada hoje eu preciso clicar no botão confirmar qual o motivo",
    ):
        assert (
            await _try_fast_command(deps, analytical_question) is None
        ), analytical_question


async def test_fast_path_preserves_existing_conversation_history(
    auth_client,
    tenant_users,
    test_redis,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    token = await _login(auth_client, owner)
    saved = await auth_client.patch(
        SETTINGS,
        headers=_auth(token),
        json={
            "ai_provider": "groq",
            "ai_model": "openai/gpt-oss-120b",
            "ai_api_key": "gsk_test_key",
        },
    )
    assert saved.status_code == 200, saved.text

    first = await auth_client.post(
        COMMAND,
        headers=_auth(token),
        json={"text": "Quais serviços vocês oferecem?"},
    )
    assert first.status_code == 200, first.text
    conversation_id = UUID(first.json()["conversation_id"])

    second = await auth_client.post(
        COMMAND,
        headers=_auth(token),
        json={
            "text": "Quem atende?",
            "conversation_id": str(conversation_id),
        },
    )
    assert second.status_code == 200, second.text

    history = await _load_history(
        test_redis,
        tenant_id=owner.tenant_id,
        user_id=owner.user_id,
        conversation_id=conversation_id,
    )
    assert history is not None
    assert len(history) == 4


async def test_fast_path_understands_tomorrow(
    auth_client,
    tenant_users,
    app_session,
    test_redis,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    await set_tenant_context(app_session, owner.tenant_id)
    deps = _deps(app_session, test_redis, _principal(owner))
    tomorrow = deps.today + timedelta(days=1)
    reply = await _try_fast_command(
        deps,
        "Quais horários livres para mim amanhã?",
    )
    assert reply is not None
    assert tomorrow.strftime("%d/%m/%Y") in reply


async def test_command_endpoint_requires_configured_provider(
    auth_client,
    tenant_users,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    token = await _login(auth_client, owner)

    response = await auth_client.post(
        "/api/v1/ai/command",
        headers=_auth(token),
        json={"text": "Qual a agenda de hoje?"},
    )

    assert response.status_code == 409
    assert "provedor de IA" in response.json()["detail"]


async def test_confirm_endpoint_executes_draft(
    auth_client,
    tenant_users,
    app_session,
    test_redis,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    token = await _login(auth_client, owner)
    service = await _create_service(auth_client, token)
    client = await _create_client(auth_client, token)
    await set_tenant_context(app_session, owner.tenant_id)

    deps = _deps(app_session, test_redis, _principal(owner))
    await criar_rascunho_agendamento(
        _ctx(deps),
        cliente=str(client["full_name"]),
        servico=str(service["name"]),
        data_hora=f"{DAY.isoformat()} 17:00",
        colaborador="User COLLABORATOR",
    )

    response = await auth_client.post(
        COMMAND_CONFIRM,
        headers=_auth(token),
        json={"draft_id": str(deps.drafts[0].id)},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["status"] == "SCHEDULED"
    assert body["client_name"] == client["full_name"]

"""Automações: regras padrão, agendamento, execução e RBAC."""

from datetime import UTC, datetime, time, timedelta
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from app.core.config import settings
from app.db.rls import set_tenant_context
from app.db.session import create_engine, create_session_factory
from app.models import AuditLog, UserRole
from app.modules.automations.service import run_due
from sqlalchemy import select

pytestmark = [pytest.mark.security, pytest.mark.integration]

TZ = ZoneInfo("America/Sao_Paulo")
DAY = datetime.now(TZ).date() + timedelta(days=1)
LOGIN = "/api/v1/auth/login"
SERVICES = "/api/v1/services"
CLIENTS = "/api/v1/clients"
APPOINTMENTS = "/api/v1/appointments"
RULES = "/api/v1/automations/rules"
RUNS = "/api/v1/automations/runs"
RUN = "/api/v1/automations/run"


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def _login(auth_client, user) -> str:
    response = await auth_client.post(
        LOGIN,
        json={
            "tenant_slug": user.tenant_slug,
            "email": user.email,
            "password": user.password,
        },
    )
    assert response.status_code == 200
    return response.json()["access_token"]


async def _appointment(auth_client, token: str, collaborator_id, hour: int) -> dict:
    suffix = uuid4().hex[:6]
    service = await auth_client.post(
        SERVICES,
        headers=_auth(token),
        json={
            "name": f"Automação {suffix}",
            "duration_minutes": 30,
            "buffer_minutes": 0,
            "price": "80.00",
            "cost": "10.00",
        },
    )
    assert service.status_code == 201, service.text
    client = await auth_client.post(
        CLIENTS,
        headers=_auth(token),
        json={
            "full_name": "Cliente Automação",
            "phone": f"119{uuid4().int % 10**8:08d}",
        },
    )
    assert client.status_code == 201
    appointment = await auth_client.post(
        APPOINTMENTS,
        headers=_auth(token),
        json={
            "client_id": client.json()["id"],
            "service_id": service.json()["id"],
            "collaborator_id": str(collaborator_id),
            "starts_at": datetime.combine(DAY, time(hour), tzinfo=TZ).isoformat(),
        },
    )
    assert appointment.status_code == 201, appointment.text
    return appointment.json()


async def test_default_rules_schedule_and_run(
    auth_client,
    tenant_users,
    monkeypatch,
) -> None:
    monkeypatch.setattr(settings, "whatsapp_provider", "mock")
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, tenant_users.users[UserRole.OWNER])
    appointment = await _appointment(
        auth_client,
        token,
        collaborator.user_id,
        hour=10,
    )

    rules = await auth_client.get(RULES, headers=_auth(token))
    assert rules.status_code == 200, rules.text
    triggers = {item["trigger"] for item in rules.json()}
    assert {
        "BOOKING_CONFIRMATION",
        "REMINDER_24H",
        "REMINDER_2H",
        "CHECKIN_REMINDER",
        "POST_SERVICE",
        "WINBACK_60D",
        "BIRTHDAY",
    } <= triggers
    reminder = next(
        item for item in rules.json() if item["trigger"] == "REMINDER_2H"
    )
    assert reminder["is_active"] is True

    runs = await auth_client.get(RUNS, headers=_auth(token))
    assert runs.status_code == 200
    assert any(
        run["appointment_id"] == appointment["id"] for run in runs.json()
    )

    executed = await auth_client.post(RUN, headers=_auth(token))
    assert executed.status_code == 200, executed.text
    assert executed.json()["processed"] >= 1
    assert executed.json()["sent"] >= 1

    after = await auth_client.get(RUNS, headers=_auth(token))
    sent = [
        item
        for item in after.json()
        if item["appointment_id"] == appointment["id"]
        and item["status"] == "SENT"
    ]
    assert sent

    disabled = await auth_client.patch(
        f"{RULES}/{reminder['id']}",
        headers=_auth(token),
        json={"is_active": False, "template": "Lembrete desativado"},
    )
    assert disabled.status_code == 200
    assert disabled.json()["is_active"] is False
    assert disabled.json()["template"] == "Lembrete desativado"

    second = await _appointment(
        auth_client,
        token,
        collaborator.user_id,
        hour=11,
    )
    runs_second = await auth_client.get(RUNS, headers=_auth(token))
    reminder_runs = [
        item
        for item in runs_second.json()
        if item["appointment_id"] == second["id"]
        and item["rule_id"] == reminder["id"]
    ]
    assert reminder_runs == []


async def test_automations_are_manager_only(
    auth_client,
    tenant_users,
) -> None:
    collaborator_token = await _login(
        auth_client,
        tenant_users.users[UserRole.COLLABORATOR],
    )
    for endpoint in (RULES, RUNS):
        response = await auth_client.get(
            endpoint,
            headers=_auth(collaborator_token),
        )
        assert response.status_code == 403

    admin_token = await _login(
        auth_client,
        tenant_users.users[UserRole.ADMIN],
    )
    allowed = await auth_client.get(RULES, headers=_auth(admin_token))
    assert allowed.status_code == 200


async def _client_and_service(
    auth_client,
    token: str,
    collaborator_id,
    hour: int,
) -> dict:
    suffix = uuid4().hex[:6]
    service = await auth_client.post(
        SERVICES,
        headers=_auth(token),
        json={
            "name": f"Automação {suffix}",
            "duration_minutes": 30,
            "buffer_minutes": 0,
            "price": "80.00",
            "cost": "10.00",
        },
    )
    assert service.status_code == 201, service.text
    client = await auth_client.post(
        CLIENTS,
        headers=_auth(token),
        json={
            "full_name": f"Cliente {suffix}",
            "phone": f"119{uuid4().int % 10**8:08d}",
        },
    )
    assert client.status_code == 201, client.text
    appointment = await auth_client.post(
        APPOINTMENTS,
        headers=_auth(token),
        json={
            "client_id": client.json()["id"],
            "service_id": service.json()["id"],
            "collaborator_id": str(collaborator_id),
            "starts_at": datetime.combine(
                DAY,
                time(hour),
                tzinfo=TZ,
            ).isoformat(),
        },
    )
    assert appointment.status_code == 201, appointment.text
    return {
        "client": client.json(),
        "appointment": appointment.json(),
    }


async def test_checkin_reminder_renders_public_link_and_skips_checked_in(
    auth_client,
    tenant_users,
    app_session,
    monkeypatch,
) -> None:
    monkeypatch.setattr(
        settings,
        "public_booking_base_url",
        "https://sora.test",
    )
    sent: list[str] = []

    async def fake_send(**kwargs: object) -> bool:
        content = kwargs.get("text")
        if isinstance(content, str):
            sent.append(content)
        return True

    monkeypatch.setattr(
        "app.modules.automations.service.send_whatsapp_message",
        fake_send,
    )
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    owner = tenant_users.users[UserRole.OWNER]
    token = await _login(auth_client, owner)
    appointment = await _appointment(
        auth_client,
        token,
        collaborator.user_id,
        hour=10,
    )
    rules = await auth_client.get(RULES, headers=_auth(token))
    assert rules.status_code == 200
    checkin_rule = next(
        item for item in rules.json() if item["trigger"] == "CHECKIN_REMINDER"
    )
    assert checkin_rule["delay_minutes"] == -60
    assert "{checkin_url}" in checkin_rule["template"]

    starts_at = datetime.fromisoformat(appointment["starts_at"]).astimezone(UTC)
    await set_tenant_context(app_session, tenant_users.tenant_id)
    executed = await run_due(
        app_session,
        tenant_id=tenant_users.tenant_id,
        now=starts_at - timedelta(minutes=30),
    )
    assert executed["sent"] >= 1
    checkin_messages = [
        text
        for text in sent
        if f"https://sora.test/checkin/{tenant_users.tenant_slug}/" in text
    ]
    assert len(checkin_messages) == 1
    assert "check-in" in checkin_messages[0]
    assert "{checkin_url}" not in checkin_messages[0]

    # Cliente que já fez check-in não recebe novamente o lembrete de check-in.
    second = await _appointment(
        auth_client,
        token,
        collaborator.user_id,
        hour=15,
    )
    checked = await auth_client.post(
        f"{APPOINTMENTS}/{second['id']}/checkin",
        headers=_auth(token),
    )
    assert checked.status_code == 200, checked.text
    second_start = datetime.fromisoformat(second["starts_at"]).astimezone(UTC)
    await set_tenant_context(app_session, tenant_users.tenant_id)
    await run_due(
        app_session,
        tenant_id=tenant_users.tenant_id,
        now=second_start - timedelta(minutes=30),
    )
    runs = await auth_client.get(RUNS, headers=_auth(token))
    assert runs.status_code == 200
    skipped_checkin = [
        item
        for item in runs.json()
        if item["appointment_id"] == second["id"]
        and item["rule_id"] == checkin_rule["id"]
    ]
    assert skipped_checkin
    assert skipped_checkin[0]["status"] == "SKIPPED"
    assert skipped_checkin[0]["error"] == "Check-in já realizado"

    # Execuções atrasadas de lembretes/confirmações após o início do
    # atendimento não são enviadas retroativamente.
    third = await _appointment(
        auth_client,
        token,
        collaborator.user_id,
        hour=16,
    )
    third_start = datetime.fromisoformat(third["starts_at"]).astimezone(UTC)
    await set_tenant_context(app_session, tenant_users.tenant_id)
    await run_due(
        app_session,
        tenant_id=tenant_users.tenant_id,
        now=third_start + timedelta(minutes=20),
    )
    runs_after = await auth_client.get(RUNS, headers=_auth(token))
    stale = [
        item
        for item in runs_after.json()
        if item["appointment_id"] == third["id"]
        and item["status"] == "SKIPPED"
        and item["error"] == "Horário do atendimento já passou"
    ]
    assert stale


async def test_opt_out_and_paused_clients_are_skipped_and_audited(
    auth_client,
    tenant_users,
    database_urls,
    monkeypatch,
) -> None:
    monkeypatch.setattr(settings, "whatsapp_provider", "mock")
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, tenant_users.users[UserRole.OWNER])

    opt_out = await _client_and_service(
        auth_client,
        token,
        collaborator.user_id,
        hour=12,
    )
    assert opt_out["client"]["whatsapp_opt_in"] is True
    assert opt_out["client"]["automation_paused"] is False

    disabled = await auth_client.patch(
        f"{CLIENTS}/{opt_out['client']['id']}",
        headers=_auth(token),
        json={"whatsapp_opt_in": False},
    )
    assert disabled.status_code == 200, disabled.text
    assert disabled.json()["whatsapp_opt_in"] is False
    assert disabled.json()["automation_paused"] is False

    executed = await auth_client.post(RUN, headers=_auth(token))
    assert executed.status_code == 200, executed.text
    runs = await auth_client.get(RUNS, headers=_auth(token))
    opt_out_runs = [
        item
        for item in runs.json()
        if item["appointment_id"] == opt_out["appointment"]["id"]
    ]
    assert opt_out_runs
    assert any(item["status"] == "SKIPPED" for item in opt_out_runs)
    assert not any(
        item["status"] in ("SENT", "FAILED") for item in opt_out_runs
    )
    assert all(
        item["error"] == "Preferência de contato do cliente"
        for item in opt_out_runs
        if item["status"] == "SKIPPED"
    )

    paused = await _client_and_service(
        auth_client,
        token,
        collaborator.user_id,
        hour=13,
    )
    paused_response = await auth_client.patch(
        f"{CLIENTS}/{paused['client']['id']}",
        headers=_auth(token),
        json={"automation_paused": True},
    )
    assert paused_response.status_code == 200, paused_response.text
    assert paused_response.json()["automation_paused"] is True

    executed_paused = await auth_client.post(RUN, headers=_auth(token))
    assert executed_paused.status_code == 200, executed_paused.text
    runs_after = await auth_client.get(RUNS, headers=_auth(token))
    paused_runs = [
        item
        for item in runs_after.json()
        if item["appointment_id"] == paused["appointment"]["id"]
    ]
    assert paused_runs
    assert any(item["status"] == "SKIPPED" for item in paused_runs)
    assert not any(
        item["status"] in ("SENT", "FAILED") for item in paused_runs
    )
    assert all(
        item["error"] == "Preferência de contato do cliente"
        for item in paused_runs
        if item["status"] == "SKIPPED"
    )

    blocked = await _client_and_service(
        auth_client,
        token,
        collaborator.user_id,
        hour=14,
    )
    blocked_response = await auth_client.patch(
        f"{CLIENTS}/{blocked['client']['id']}",
        headers=_auth(token),
        json={"is_blocked": True},
    )
    assert blocked_response.status_code == 200, blocked_response.text
    executed_blocked = await auth_client.post(RUN, headers=_auth(token))
    assert executed_blocked.status_code == 200, executed_blocked.text
    runs_blocked = await auth_client.get(RUNS, headers=_auth(token))
    blocked_runs = [
        item
        for item in runs_blocked.json()
        if item["appointment_id"] == blocked["appointment"]["id"]
    ]
    assert blocked_runs
    assert any(item["status"] == "SKIPPED" for item in blocked_runs)
    assert not any(
        item["status"] in ("SENT", "FAILED") for item in blocked_runs
    )
    assert all(
        item["error"] == "Cliente bloqueado para atendimento"
        for item in blocked_runs
        if item["status"] == "SKIPPED"
    )

    # Reexecutar não reenvia nem recria a execução (idempotência).
    repeated = await auth_client.post(RUN, headers=_auth(token))
    assert repeated.status_code == 200
    runs_final = await auth_client.get(RUNS, headers=_auth(token))
    assert not any(
        item["status"] == "SENT"
        and item["appointment_id"]
        in {opt_out["appointment"]["id"], paused["appointment"]["id"]}
        for item in runs_final.json()
    )

    engine = create_engine(database_urls["owner"])
    factory = create_session_factory(engine)
    try:
        async with factory() as session:
            audits = (
                await session.execute(
                    select(AuditLog.action, AuditLog.details).where(
                        AuditLog.tenant_id == tenant_users.tenant_id,
                        AuditLog.action == "client.contact_preferences",
                    )
                )
            ).all()
    finally:
        await engine.dispose()

    assert len(audits) >= 2
    details = [dict(row.details or {}) for row in audits]
    assert any(
        item.get("whatsapp_opt_in") is False for item in details
    )
    assert any(
        item.get("automation_paused") is True for item in details
    )

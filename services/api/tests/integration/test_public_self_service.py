"""Autoatendimento do cliente via link mágico (Zero-Leak)."""

from datetime import UTC, datetime, time, timedelta
from decimal import Decimal
from urllib.parse import parse_qs, urlparse
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

import pytest
from app.core.config import settings
from app.db.session import create_engine, create_session_factory
from app.models import Appointment, AppointmentStatus, ClientCredit, UserRole
from sqlalchemy import select

pytestmark = [pytest.mark.security, pytest.mark.integration]

TZ = ZoneInfo("America/Sao_Paulo")
DAY = datetime.now(TZ).date() + timedelta(days=10)
LOGIN = "/api/v1/auth/login"
SERVICES = "/api/v1/services"
CLIENTS = "/api/v1/clients"
APPOINTMENTS = "/api/v1/appointments"
PLANS = "/api/v1/subscription-plans"
SUBSCRIPTIONS = "/api/v1/subscriptions"
RUNS = "/api/v1/automations/runs"


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _internal() -> dict[str, str]:
    return {"X-Internal-Token": settings.internal_api_token}


def _phone() -> str:
    return f"119{uuid4().int % 10**8:08d}"


def _at(hour: int, minute: int = 0) -> datetime:
    return datetime.combine(DAY, time(hour, minute), tzinfo=TZ).astimezone(UTC)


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


async def _create_service(
    auth_client,
    token: str,
    *,
    duration_minutes: int = 60,
    buffer_minutes: int = 10,
    requires_deposit: bool = False,
) -> dict[str, object]:
    response = await auth_client.post(
        SERVICES,
        headers=_auth(token),
        json={
            "name": f"Serviço {uuid4().hex[:6]}",
            "duration_minutes": duration_minutes,
            "buffer_minutes": buffer_minutes,
            "price": "120.00",
            "cost": "20.00",
            "requires_deposit": requires_deposit,
            "deposit_amount": "30.00" if requires_deposit else None,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _create_client(
    auth_client,
    token: str,
    *,
    phone: str | None = None,
) -> dict[str, object]:
    suffix = uuid4().hex[:8]
    response = await auth_client.post(
        CLIENTS,
        headers=_auth(token),
        json={
            "full_name": f"Cliente {suffix}",
            "phone": phone or _phone(),
            "email": f"cliente-{suffix}@example.com",
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _create_plan(
    auth_client,
    token: str,
    service_id: object,
    *,
    uses_per_cycle: int = 2,
) -> dict[str, object]:
    response = await auth_client.post(
        PLANS,
        headers=_auth(token),
        json={
            "name": f"Clube {uuid4().hex[:6]}",
            "price": "199.90",
            "billing_cycle": "MONTHLY",
            "items": [
                {
                    "service_id": service_id,
                    "uses_per_cycle": uses_per_cycle,
                }
            ],
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _contract(
    auth_client,
    token: str,
    *,
    client_id: object,
    plan_id: object,
) -> dict[str, object]:
    response = await auth_client.post(
        f"{CLIENTS}/{client_id}/subscriptions",
        headers=_auth(token),
        json={"plan_id": plan_id},
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _internal_appointment(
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


async def _magic_link(
    auth_client,
    slug: str,
    phone: str,
) -> str:
    response = await auth_client.post(
        f"/api/v1/public/{slug}/magic-link",
        headers=_internal(),
        json={"phone": phone},
    )
    assert response.status_code == 200, response.text
    return parse_qs(urlparse(response.json()["url"]).query)["t"][0]


def _self_keys() -> set[str]:
    return {
        "id",
        "service_id",
        "service_name",
        "collaborator_id",
        "collaborator_name",
        "starts_at",
        "ends_at",
        "status",
        "deposit_amount",
        "used_subscription",
        "checked_in_at",
        "checkin_url",
    }


async def test_self_service_requires_valid_tenant_scoped_magic_token(
    auth_client,
    tenant_users,
    auth_user,
) -> None:
    magic = await _magic_link(
        auth_client,
        tenant_users.tenant_slug,
        _phone(),
    )

    missing = await auth_client.get(
        f"/api/v1/public/{tenant_users.tenant_slug}/appointments",
    )
    assert missing.status_code == 422

    invalid = await auth_client.get(
        f"/api/v1/public/{tenant_users.tenant_slug}/appointments",
        params={"t": "token-invalido"},
    )
    assert invalid.status_code == 401

    cross_tenant = await auth_client.get(
        f"/api/v1/public/{auth_user.tenant_slug}/appointments",
        params={"t": magic},
    )
    assert cross_tenant.status_code == 401

    cross_benefits = await auth_client.get(
        f"/api/v1/public/{auth_user.tenant_slug}/benefits",
        params={"t": magic},
    )
    assert cross_benefits.status_code == 401


async def test_list_returns_only_own_appointments_without_internal_fields(
    auth_client,
    tenant_users,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, owner)
    service = await _create_service(auth_client, token)
    phone_a = _phone()
    client_a = await _create_client(auth_client, token, phone=phone_a)
    client_b = await _create_client(auth_client, token)

    future = await _internal_appointment(
        auth_client,
        token,
        client_id=client_a["id"],
        service_id=service["id"],
        collaborator_id=collaborator.user_id,
        starts_at=_at(10),
    )
    cancelled = await _internal_appointment(
        auth_client,
        token,
        client_id=client_a["id"],
        service_id=service["id"],
        collaborator_id=collaborator.user_id,
        starts_at=_at(12),
    )
    cancelled_response = await auth_client.patch(
        f"{APPOINTMENTS}/{cancelled['id']}",
        headers=_auth(token),
        json={"status": "CANCELLED"},
    )
    assert cancelled_response.status_code == 200
    other = await _internal_appointment(
        auth_client,
        token,
        client_id=client_b["id"],
        service_id=service["id"],
        collaborator_id=collaborator.user_id,
        starts_at=_at(14),
    )

    magic = await _magic_link(auth_client, tenant_users.tenant_slug, phone_a)
    response = await auth_client.get(
        f"/api/v1/public/{tenant_users.tenant_slug}/appointments",
        params={"t": magic},
    )

    assert response.status_code == 200, response.text
    body = response.json()
    ids = {item["id"] for item in body}
    assert future["id"] in ids
    assert cancelled["id"] in ids
    assert other["id"] not in ids
    for item in body:
        assert set(item) == _self_keys()
    assert body[0]["id"] == future["id"]
    assert body[0]["checkin_url"]
    raw = response.text
    for forbidden in ("score", "is_blocked", "phone", "notes", "email"):
        assert forbidden not in raw


async def test_confirm_own_appointment_and_blocked_client_stays_neutral(
    auth_client,
    tenant_users,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, owner)
    service = await _create_service(auth_client, token)
    phone = _phone()
    client = await _create_client(auth_client, token, phone=phone)
    appointment = await _internal_appointment(
        auth_client,
        token,
        client_id=client["id"],
        service_id=service["id"],
        collaborator_id=collaborator.user_id,
        starts_at=_at(10),
    )
    magic = await _magic_link(auth_client, tenant_users.tenant_slug, phone)

    confirmed = await auth_client.post(
        f"/api/v1/public/{tenant_users.tenant_slug}/appointments/"
        f"{appointment['id']}/confirm",
        params={"t": magic},
    )
    assert confirmed.status_code == 200, confirmed.text
    assert confirmed.json()["status"] == "CONFIRMED"

    again = await auth_client.post(
        f"/api/v1/public/{tenant_users.tenant_slug}/appointments/"
        f"{appointment['id']}/confirm",
        params={"t": magic},
    )
    assert again.status_code == 200
    assert again.json()["status"] == "CONFIRMED"

    blocked_phone = _phone()
    blocked_client = await _create_client(
        auth_client,
        token,
        phone=blocked_phone,
    )
    blocked_appointment = await _internal_appointment(
        auth_client,
        token,
        client_id=blocked_client["id"],
        service_id=service["id"],
        collaborator_id=collaborator.user_id,
        starts_at=_at(14),
    )
    blocked = await auth_client.patch(
        f"{CLIENTS}/{blocked_client['id']}",
        headers=_auth(token),
        json={"is_blocked": True, "score": 5},
    )
    assert blocked.status_code == 200
    blocked_magic = await _magic_link(
        auth_client,
        tenant_users.tenant_slug,
        blocked_phone,
    )

    listed = await auth_client.get(
        f"/api/v1/public/{tenant_users.tenant_slug}/appointments",
        params={"t": blocked_magic},
    )
    assert listed.status_code == 200
    assert listed.json() == []

    benefits = await auth_client.get(
        f"/api/v1/public/{tenant_users.tenant_slug}/benefits",
        params={"t": blocked_magic},
    )
    assert benefits.status_code == 200
    assert benefits.json() == {"subscription": None, "credits": []}

    for action_path, payload in (
        (
            f"/api/v1/public/{tenant_users.tenant_slug}/appointments/"
            f"{blocked_appointment['id']}/confirm",
            None,
        ),
        (
            f"/api/v1/public/{tenant_users.tenant_slug}/appointments/"
            f"{blocked_appointment['id']}/cancel",
            None,
        ),
        (
            f"/api/v1/public/{tenant_users.tenant_slug}/appointments/"
            f"{blocked_appointment['id']}/reschedule",
            {"starts_at": _at(15).isoformat()},
        ),
    ):
        response = await auth_client.post(
            action_path,
            params={"t": blocked_magic},
            json=payload,
        )
        assert response.status_code == 409
        detail = response.json()["detail"]
        assert "recepção" in detail
        for forbidden in ("bloque", "score", "5", "motivo"):
            assert forbidden not in detail.lower()

    still_scheduled = await auth_client.get(
        f"{APPOINTMENTS}/{blocked_appointment['id']}",
        headers=_auth(token),
    )
    assert still_scheduled.status_code == 200
    assert still_scheduled.json()["status"] == "SCHEDULED"


async def test_cancel_own_appointment_releases_slot_quota_and_automations(
    auth_client,
    tenant_users,
    monkeypatch,
) -> None:
    monkeypatch.setattr(settings, "whatsapp_provider", "mock")
    owner = tenant_users.users[UserRole.OWNER]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, owner)
    service = await _create_service(auth_client, token)
    plan = await _create_plan(
        auth_client,
        token,
        service["id"],
        uses_per_cycle=1,
    )
    phone = _phone()
    client = await _create_client(auth_client, token, phone=phone)
    subscription = await _contract(
        auth_client,
        token,
        client_id=client["id"],
        plan_id=plan["id"],
    )
    magic = await _magic_link(auth_client, tenant_users.tenant_slug, phone)

    booked = await auth_client.post(
        f"/api/v1/public/{tenant_users.tenant_slug}/appointments",
        params={"t": magic},
        json={
            "service_id": service["id"],
            "collaborator_id": str(collaborator.user_id),
            "starts_at": _at(10).isoformat(),
            "full_name": client["full_name"],
        },
    )
    assert booked.status_code == 201, booked.text
    appointment = booked.json()
    assert appointment["used_subscription"] is True

    subs = await auth_client.get(SUBSCRIPTIONS, headers=_auth(token))
    assert subs.status_code == 200
    quota = next(
        item for item in subs.json() if item["id"] == subscription["id"]
    )
    assert quota["quotas"][0]["used"] == 1

    runs_before = await auth_client.get(RUNS, headers=_auth(token))
    assert runs_before.status_code == 200
    assert any(
        item["appointment_id"] == appointment["id"]
        and item["status"] == "PENDING"
        for item in runs_before.json()
    )

    cancelled = await auth_client.post(
        f"/api/v1/public/{tenant_users.tenant_slug}/appointments/"
        f"{appointment['id']}/cancel",
        params={"t": magic},
    )
    assert cancelled.status_code == 200, cancelled.text
    assert cancelled.json()["status"] == "CANCELLED"

    subs_after = await auth_client.get(SUBSCRIPTIONS, headers=_auth(token))
    quota_after = next(
        item
        for item in subs_after.json()
        if item["id"] == subscription["id"]
    )
    assert quota_after["quotas"][0]["used"] == 0

    runs_after = await auth_client.get(RUNS, headers=_auth(token))
    for run in runs_after.json():
        if run["appointment_id"] == appointment["id"]:
            assert run["status"] == "SKIPPED"

    rebuked = await _internal_appointment(
        auth_client,
        token,
        client_id=client["id"],
        service_id=service["id"],
        collaborator_id=collaborator.user_id,
        starts_at=_at(10),
    )
    assert rebuked["subscription_id"] == subscription["id"]


async def test_reschedule_enforces_duration_buffer_and_slot_lock(
    auth_client,
    tenant_users,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, owner)
    service = await _create_service(
        auth_client,
        token,
        duration_minutes=60,
        buffer_minutes=10,
    )
    phone = _phone()
    client = await _create_client(auth_client, token, phone=phone)
    other_client = await _create_client(auth_client, token)
    first = await _internal_appointment(
        auth_client,
        token,
        client_id=client["id"],
        service_id=service["id"],
        collaborator_id=collaborator.user_id,
        starts_at=_at(10),
    )
    await _internal_appointment(
        auth_client,
        token,
        client_id=other_client["id"],
        service_id=service["id"],
        collaborator_id=collaborator.user_id,
        starts_at=_at(14),
    )
    magic = await _magic_link(auth_client, tenant_users.tenant_slug, phone)

    conflict = await auth_client.post(
        f"/api/v1/public/{tenant_users.tenant_slug}/appointments/"
        f"{first['id']}/reschedule",
        params={"t": magic},
        json={"starts_at": _at(14).isoformat()},
    )
    assert conflict.status_code == 409
    assert "Horário indisponível" in conflict.json()["detail"]

    off_grid = await auth_client.post(
        f"/api/v1/public/{tenant_users.tenant_slug}/appointments/"
        f"{first['id']}/reschedule",
        params={"t": magic},
        json={"starts_at": _at(16, 15).isoformat()},
    )
    assert off_grid.status_code == 409

    moved = await auth_client.post(
        f"/api/v1/public/{tenant_users.tenant_slug}/appointments/"
        f"{first['id']}/reschedule",
        params={"t": magic},
        json={"starts_at": _at(16).isoformat()},
    )
    assert moved.status_code == 200, moved.text
    starts = datetime.fromisoformat(moved.json()["starts_at"])
    ends = datetime.fromisoformat(moved.json()["ends_at"])
    assert ends - starts == timedelta(minutes=70)

    rules_response = await auth_client.get(
        "/api/v1/automations/rules",
        headers=_auth(token),
    )
    assert rules_response.status_code == 200
    rule_triggers = {
        rule["id"]: rule["trigger"] for rule in rules_response.json()
    }
    runs_response = await auth_client.get(RUNS, headers=_auth(token))
    assert runs_response.status_code == 200
    reminder_runs = [
        run
        for run in runs_response.json()
        if run["appointment_id"] == first["id"]
        and rule_triggers.get(run["rule_id"]) in ("REMINDER_24H", "REMINDER_2H")
    ]
    assert len(reminder_runs) == 2
    for run in reminder_runs:
        trigger = rule_triggers[run["rule_id"]]
        expected_delta = (
            timedelta(hours=-24)
            if trigger == "REMINDER_24H"
            else timedelta(hours=-2)
        )
        assert datetime.fromisoformat(run["scheduled_for"]) == (
            starts + expected_delta
        )

    old_slot_free = await _internal_appointment(
        auth_client,
        token,
        client_id=other_client["id"],
        service_id=service["id"],
        collaborator_id=collaborator.user_id,
        starts_at=_at(10),
    )
    assert old_slot_free["status"] == "SCHEDULED"

    past = await auth_client.post(
        f"/api/v1/public/{tenant_users.tenant_slug}/appointments/"
        f"{first['id']}/reschedule",
        params={"t": magic},
        json={"starts_at": _at(16).replace(year=2020).isoformat()},
    )
    assert past.status_code == 422


async def test_confirm_and_cancel_reject_past_appointments(
    auth_client,
    tenant_users,
    database_urls,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, owner)
    service = await _create_service(auth_client, token)
    phone = _phone()
    client = await _create_client(auth_client, token, phone=phone)
    appointment = await _internal_appointment(
        auth_client,
        token,
        client_id=client["id"],
        service_id=service["id"],
        collaborator_id=collaborator.user_id,
        starts_at=_at(10),
    )
    magic = await _magic_link(auth_client, tenant_users.tenant_slug, phone)

    engine = create_engine(database_urls["owner"])
    factory = create_session_factory(engine)
    try:
        async with factory() as session:
            row = await session.scalar(
                select(Appointment).where(
                    Appointment.id == UUID(appointment["id"])
                )
            )
            assert row is not None
            row.starts_at = datetime.now(UTC) - timedelta(hours=2)
            row.ends_at = datetime.now(UTC) - timedelta(hours=1)
            await session.commit()
    finally:
        await engine.dispose()

    for action in ("confirm", "cancel"):
        response = await auth_client.post(
            f"/api/v1/public/{tenant_users.tenant_slug}/appointments/"
            f"{appointment['id']}/{action}",
            params={"t": magic},
        )
        assert response.status_code == 409

    engine = create_engine(database_urls["owner"])
    factory = create_session_factory(engine)
    try:
        async with factory() as session:
            row = await session.scalar(
                select(Appointment).where(
                    Appointment.id == UUID(appointment["id"])
                )
            )
            assert row is not None
            row.status = AppointmentStatus.CONFIRMED
            await session.commit()
        confirmed = await auth_client.post(
            f"/api/v1/public/{tenant_users.tenant_slug}/appointments/"
            f"{appointment['id']}/confirm",
            params={"t": magic},
        )
        assert confirmed.status_code == 409
        async with factory() as session:
            row = await session.scalar(
                select(Appointment).where(
                    Appointment.id == UUID(appointment["id"])
                )
            )
            assert row is not None
            row.status = AppointmentStatus.CANCELLED
            await session.commit()
        cancelled = await auth_client.post(
            f"/api/v1/public/{tenant_users.tenant_slug}/appointments/"
            f"{appointment['id']}/cancel",
            params={"t": magic},
        )
        assert cancelled.status_code == 409
    finally:
        await engine.dispose()


async def test_cross_phone_cannot_list_cancel_or_reschedule_other_client(
    auth_client,
    tenant_users,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, owner)
    service = await _create_service(auth_client, token)
    phone_a = _phone()
    client_a = await _create_client(auth_client, token, phone=phone_a)
    phone_b = _phone()
    await _create_client(auth_client, token, phone=phone_b)
    appointment = await _internal_appointment(
        auth_client,
        token,
        client_id=client_a["id"],
        service_id=service["id"],
        collaborator_id=collaborator.user_id,
        starts_at=_at(10),
    )
    magic_b = await _magic_link(auth_client, tenant_users.tenant_slug, phone_b)

    listed = await auth_client.get(
        f"/api/v1/public/{tenant_users.tenant_slug}/appointments",
        params={"t": magic_b},
    )
    assert listed.status_code == 200
    assert listed.json() == []

    for action_path, payload in (
        (
            f"/api/v1/public/{tenant_users.tenant_slug}/appointments/"
            f"{appointment['id']}/confirm",
            None,
        ),
        (
            f"/api/v1/public/{tenant_users.tenant_slug}/appointments/"
            f"{appointment['id']}/cancel",
            None,
        ),
        (
            f"/api/v1/public/{tenant_users.tenant_slug}/appointments/"
            f"{appointment['id']}/reschedule",
            {"starts_at": _at(15).isoformat()},
        ),
    ):
        response = await auth_client.post(
            action_path,
            params={"t": magic_b},
            json=payload,
        )
        assert response.status_code == 404

    unchanged = await auth_client.get(
        f"{APPOINTMENTS}/{appointment['id']}",
        headers=_auth(token),
    )
    assert unchanged.status_code == 200
    assert unchanged.json()["status"] == "SCHEDULED"


async def test_benefits_lists_only_own_active_credits_and_quotas(
    auth_client,
    tenant_users,
    database_urls,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, owner)
    service = await _create_service(auth_client, token)
    plan = await _create_plan(
        auth_client,
        token,
        service["id"],
        uses_per_cycle=2,
    )
    phone_a = _phone()
    client_a = await _create_client(auth_client, token, phone=phone_a)
    client_b = await _create_client(auth_client, token)
    await _contract(
        auth_client,
        token,
        client_id=client_a["id"],
        plan_id=plan["id"],
    )
    await _internal_appointment(
        auth_client,
        token,
        client_id=client_a["id"],
        service_id=service["id"],
        collaborator_id=collaborator.user_id,
        starts_at=_at(10),
    )

    engine = create_engine(database_urls["owner"])
    factory = create_session_factory(engine)
    today = datetime.now(TZ).date()
    try:
        async with factory() as session:
            session.add_all(
                [
                    ClientCredit(
                        tenant_id=tenant_users.tenant_id,
                        client_id=UUID(str(client_a["id"])),
                        amount=Decimal("50.00"),
                        used_amount=Decimal("10.00"),
                        reason="BIRTHDAY",
                        reference="active-a",
                        expires_at=today + timedelta(days=10),
                    ),
                    ClientCredit(
                        tenant_id=tenant_users.tenant_id,
                        client_id=UUID(str(client_a["id"])),
                        amount=Decimal("30.00"),
                        used_amount=Decimal("0.00"),
                        reason="BIRTHDAY",
                        reference="expired-a",
                        expires_at=today - timedelta(days=1),
                    ),
                    ClientCredit(
                        tenant_id=tenant_users.tenant_id,
                        client_id=UUID(str(client_b["id"])),
                        amount=Decimal("80.00"),
                        used_amount=Decimal("0.00"),
                        reason="BIRTHDAY",
                        reference="active-b",
                        expires_at=today + timedelta(days=10),
                    ),
                ]
            )
            await session.commit()
    finally:
        await engine.dispose()

    magic = await _magic_link(auth_client, tenant_users.tenant_slug, phone_a)
    response = await auth_client.get(
        f"/api/v1/public/{tenant_users.tenant_slug}/benefits",
        params={"t": magic},
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["subscription"]["plan_id"] == plan["id"]
    assert body["subscription"]["quotas"][0]["used"] == 1
    assert body["subscription"]["quotas"][0]["remaining"] == 1
    assert len(body["credits"]) == 1
    credit = body["credits"][0]
    assert set(credit) == {
        "amount",
        "used_amount",
        "remaining_amount",
        "reason",
        "reference",
        "expires_at",
        "is_available",
    }
    assert credit["reference"] == "active-a"
    assert credit["remaining_amount"] == "40.00"
    raw = response.text
    for forbidden in ("score", "is_blocked", "phone", "active-b", "expired-a"):
        assert forbidden not in raw

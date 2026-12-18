"""Check-in digital: link, marcação e idempotência."""

from datetime import datetime, time, timedelta
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from app.db.session import create_engine, create_session_factory
from app.models import AuditLog, UserRole
from sqlalchemy import select

pytestmark = [pytest.mark.security, pytest.mark.integration]

TZ = ZoneInfo("America/Sao_Paulo")
DAY = datetime.now(TZ).date() + timedelta(days=1)
LOGIN = "/api/v1/auth/login"
SERVICES = "/api/v1/services"
CLIENTS = "/api/v1/clients"
APPOINTMENTS = "/api/v1/appointments"
CHECKIN = "/api/v1/public/checkin"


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


async def _appointment(
    auth_client,
    tenant_users,
    *,
    hour: int = 9,
    collaborator_id: object | None = None,
) -> dict:
    token = await _login(auth_client, tenant_users.users[UserRole.OWNER])
    suffix = uuid4().hex[:6]
    service = await auth_client.post(
        SERVICES,
        headers=_auth(token),
        json={
            "name": f"Checkin {suffix}",
            "duration_minutes": 30,
            "buffer_minutes": 0,
            "price": "80.00",
            "cost": "10.00",
        },
    )
    assert service.status_code == 201
    client = await auth_client.post(
        CLIENTS,
        headers=_auth(token),
        json={
            "full_name": "Cliente Checkin",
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
            "collaborator_id": str(
                collaborator_id
                or tenant_users.users[UserRole.COLLABORATOR].user_id
            ),
            "starts_at": datetime.combine(
                DAY,
                time(hour),
                tzinfo=TZ,
            ).isoformat(),
        },
    )
    assert appointment.status_code == 201, appointment.text
    return {"token": token, "appointment": appointment.json()}


async def test_public_checkin_marks_arrival(
    auth_client,
    tenant_users,
) -> None:
    data = await _appointment(auth_client, tenant_users)
    link = await auth_client.post(
        f"{APPOINTMENTS}/{data['appointment']['id']}/checkin-link",
        headers=_auth(data["token"]),
    )
    assert link.status_code == 200, link.text
    assert f"/checkin/{tenant_users.tenant_slug}/" in link.json()["url"]

    checkin_token = link.json()["token"]
    before = await auth_client.get(
        f"{CHECKIN}/{tenant_users.tenant_slug}/{checkin_token}"
    )
    assert before.status_code == 200, before.text
    assert before.json()["can_checkin"] is True
    assert before.json()["checked_in_at"] is None
    assert before.json()["client_name"] == "Cliente"

    marked = await auth_client.post(
        f"{CHECKIN}/{tenant_users.tenant_slug}/{checkin_token}"
    )
    assert marked.status_code == 200, marked.text
    assert marked.json()["checked_in_at"] is not None
    assert marked.json()["can_checkin"] is False

    again = await auth_client.post(
        f"{CHECKIN}/{tenant_users.tenant_slug}/{checkin_token}"
    )
    assert again.status_code == 200
    assert again.json()["checked_in_at"] == marked.json()["checked_in_at"]

    internal = await auth_client.get(
        f"{APPOINTMENTS}/{data['appointment']['id']}",
        headers=_auth(data["token"]),
    )
    assert internal.status_code == 200
    assert internal.json()["checked_in_at"] is not None

    invalid = await auth_client.get(
        f"{CHECKIN}/{tenant_users.tenant_slug}/token-invalido"
    )
    assert invalid.status_code == 404


async def test_checkin_link_requires_scope_and_slug_isolation(
    auth_client,
    tenant_users,
    auth_user,
) -> None:
    data = await _appointment(auth_client, tenant_users)
    collaborator_token = await _login(
        auth_client,
        tenant_users.users[UserRole.COLLABORATOR],
    )
    allowed = await auth_client.post(
        f"{APPOINTMENTS}/{data['appointment']['id']}/checkin-link",
        headers=_auth(collaborator_token),
    )
    assert allowed.status_code == 200

    other_token = await _login(auth_client, auth_user)
    forbidden = await auth_client.post(
        f"{APPOINTMENTS}/{data['appointment']['id']}/checkin-link",
        headers=_auth(other_token),
    )
    assert forbidden.status_code == 404

    link = await auth_client.post(
        f"{APPOINTMENTS}/{data['appointment']['id']}/checkin-link",
        headers=_auth(data["token"]),
    )
    wrong_slug = await auth_client.get(
        f"{CHECKIN}/{auth_user.tenant_slug}/{link.json()['token']}"
    )
    assert wrong_slug.status_code == 404


async def test_app_checkin_rbac_idempotency_and_audit(
    auth_client,
    tenant_users,
    auth_user,
    database_urls,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    admin = tenant_users.users[UserRole.ADMIN]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    own = await _appointment(auth_client, tenant_users, hour=9)
    other = await _appointment(
        auth_client,
        tenant_users,
        hour=10,
        collaborator_id=owner.user_id,
    )
    collab_token = await _login(auth_client, collaborator)
    admin_token = await _login(auth_client, admin)

    marked = await auth_client.post(
        f"{APPOINTMENTS}/{own['appointment']['id']}/checkin",
        headers=_auth(collab_token),
    )
    assert marked.status_code == 200, marked.text
    checked_at = marked.json()["checked_in_at"]
    assert checked_at is not None

    again = await auth_client.post(
        f"{APPOINTMENTS}/{own['appointment']['id']}/checkin",
        headers=_auth(collab_token),
    )
    assert again.status_code == 200
    assert again.json()["checked_in_at"] == checked_at

    forbidden = await auth_client.post(
        f"{APPOINTMENTS}/{other['appointment']['id']}/checkin",
        headers=_auth(collab_token),
    )
    assert forbidden.status_code == 404

    by_admin = await auth_client.post(
        f"{APPOINTMENTS}/{other['appointment']['id']}/checkin",
        headers=_auth(admin_token),
    )
    assert by_admin.status_code == 200, by_admin.text
    assert by_admin.json()["checked_in_at"] is not None

    foreign = await _appointment(auth_client, tenant_users, hour=11)
    foreign_token = await _login(auth_client, auth_user)
    cross_tenant = await auth_client.post(
        f"{APPOINTMENTS}/{foreign['appointment']['id']}/checkin",
        headers=_auth(foreign_token),
    )
    assert cross_tenant.status_code == 404

    engine = create_engine(database_urls["owner"])
    factory = create_session_factory(engine)
    try:
        async with factory() as session:
            actions = list(
                (
                    await session.scalars(
                        select(AuditLog.action).where(
                            AuditLog.tenant_id == tenant_users.tenant_id,
                            AuditLog.action == "appointment.checkin",
                        )
                    )
                ).all()
            )
    finally:
        await engine.dispose()
    assert len(actions) >= 3


async def test_waiting_room_endpoint_minimizes_pii(
    auth_client,
    tenant_users,
) -> None:
    data = await _appointment(auth_client, tenant_users)
    appointment_id = data["appointment"]["id"]
    checked = await auth_client.post(
        f"{APPOINTMENTS}/{appointment_id}/checkin",
        headers=_auth(data["token"]),
    )
    assert checked.status_code == 200, checked.text

    response = await auth_client.get(
        f"{APPOINTMENTS}/waiting-room",
        headers=_auth(data["token"]),
        params={"date": DAY.isoformat()},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    item = next(item for item in body if item["id"] == appointment_id)
    assert set(item) == {
        "id",
        "client_display_name",
        "starts_at",
        "checked_in_at",
    }
    assert item["client_display_name"] == "Cliente C."
    assert "service_name" not in item
    assert "Cliente Checkin" not in response.text

    anonymous = await auth_client.get(f"{APPOINTMENTS}/waiting-room")
    assert anonymous.status_code == 401
    collaborator_token = await _login(
        auth_client,
        tenant_users.users[UserRole.COLLABORATOR],
    )
    forbidden = await auth_client.get(
        f"{APPOINTMENTS}/waiting-room",
        headers=_auth(collaborator_token),
    )
    assert forbidden.status_code == 403


async def test_app_checkin_rejects_closed_statuses(
    auth_client,
    tenant_users,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    token = await _login(auth_client, owner)
    closed_statuses = ("CANCELLED", "EXPIRED", "COMPLETED", "NO_SHOW")
    for index, status in enumerate(closed_statuses):
        data = await _appointment(
            auth_client,
            tenant_users,
            hour=9 + index,
        )
        updated = await auth_client.patch(
            f"{APPOINTMENTS}/{data['appointment']['id']}",
            headers=_auth(token),
            json={"status": status},
        )
        assert updated.status_code == 200, updated.text

        response = await auth_client.post(
            f"{APPOINTMENTS}/{data['appointment']['id']}/checkin",
            headers=_auth(token),
        )
        assert response.status_code == 409
        assert response.json()["detail"] == (
            "Check-in indisponível para este agendamento"
        )

        unchanged = await auth_client.get(
            f"{APPOINTMENTS}/{data['appointment']['id']}",
            headers=_auth(token),
        )
        assert unchanged.status_code == 200
        assert unchanged.json()["checked_in_at"] is None

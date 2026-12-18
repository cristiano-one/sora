"""Integração dos workers: scheduler, fila, idempotência e RLS real."""

from datetime import datetime, timedelta
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

import pytest
from app.core.config import settings
from app.db.session import create_engine, create_session_factory
from app.models import Client, UserRole
from app.workers.queue import (
    QueueJob,
    enqueue_job,
    queue_key,
    queue_lock_key,
)
from app.workers.queue import (
    run_once as queue_run_once,
)
from app.workers.scheduler import run_once as scheduler_run_once
from sqlalchemy import select

pytestmark = [pytest.mark.security, pytest.mark.integration]

TZ = ZoneInfo("America/Sao_Paulo")
TODAY = datetime.now(TZ).date()
LOGIN = "/api/v1/auth/login"
CLIENTS = "/api/v1/clients"
SETTINGS = "/api/v1/tenants/settings"
CREDITS = "/api/v1/ai/birthday-credits"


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
    assert response.status_code == 200, response.text
    return response.json()["access_token"]


async def _set_birthday_amount(
    auth_client,
    token: str,
    amount: str,
) -> None:
    response = await auth_client.patch(
        SETTINGS,
        headers=_auth(token),
        json={"birthday_credit_amount": amount},
    )
    assert response.status_code == 200, response.text


async def _create_client(
    auth_client,
    token: str,
    *,
    name: str,
    birth_date: str | None = None,
) -> dict[str, object]:
    payload: dict[str, object] = {
        "full_name": name,
        "phone": f"119{uuid4().int % 10**8:08d}",
    }
    if birth_date is not None:
        payload["birth_date"] = birth_date
    response = await auth_client.post(
        CLIENTS,
        headers=_auth(token),
        json=payload,
    )
    assert response.status_code == 201, response.text
    return response.json()


def _birthday_date(days_ahead: int = 1) -> str:
    return (TODAY + timedelta(days=days_ahead)).replace(year=1990).isoformat()


async def test_scheduler_runs_jobs_idempotently_and_isolates_tenants(
    auth_client,
    tenant_users,
    auth_user,
    database_urls,
    test_redis,
    monkeypatch,
) -> None:
    monkeypatch.setattr(settings, "whatsapp_provider", "mock")
    monkeypatch.setattr(settings, "database_url", database_urls["app"])
    monkeypatch.setattr(
        settings,
        "migration_database_url",
        database_urls["owner"],
    )

    token_a = await _login(
        auth_client,
        tenant_users.users[UserRole.OWNER],
    )
    token_b = await _login(auth_client, auth_user)
    await _set_birthday_amount(auth_client, token_a, "15.00")
    await _set_birthday_amount(auth_client, token_b, "20.00")
    client_a = await _create_client(
        auth_client,
        token_a,
        name=f"Aniversariante A {uuid4().hex[:6]}",
        birth_date=_birthday_date(),
    )
    client_b = await _create_client(
        auth_client,
        token_b,
        name=f"Aniversariante B {uuid4().hex[:6]}",
        birth_date=_birthday_date(),
    )

    first = await scheduler_run_once(redis=test_redis)

    assert first.errors == 0
    jobs = {job.name: job for job in first.jobs}
    assert jobs["birthday_credits"].ok is True
    assert jobs["automations"].ok is True
    birthday_first = jobs["birthday_credits"].result
    assert birthday_first is not None
    assert birthday_first.created >= 2

    credits_a = await auth_client.get(
        CREDITS,
        headers=_auth(token_a),
        params={"year": str(TODAY.year)},
    )
    credits_b = await auth_client.get(
        CREDITS,
        headers=_auth(token_b),
        params={"year": str(TODAY.year)},
    )
    assert credits_a.status_code == 200
    assert credits_b.status_code == 200
    ids_a = {item["id"] for item in credits_a.json()}
    ids_b = {item["id"] for item in credits_b.json()}
    assert any(
        item["client_id"] == client_a["id"] for item in credits_a.json()
    )
    assert all(item["client_id"] != client_b["id"] for item in credits_a.json())
    assert any(
        item["client_id"] == client_b["id"] for item in credits_b.json()
    )
    assert all(item["client_id"] != client_a["id"] for item in credits_b.json())
    assert ids_a.isdisjoint(ids_b)

    # Segunda execução é idempotente: nenhum crédito novo.
    second = await scheduler_run_once(redis=test_redis)
    assert second.errors == 0
    birthday_second = {
        job.name: job for job in second.jobs
    }["birthday_credits"].result
    assert birthday_second is not None
    assert birthday_second.created == 0
    assert await test_redis.get("scheduler:lock:birthday_credits") is None
    assert await test_redis.get("scheduler:lock:automations") is None


async def test_queue_worker_enforces_rls_and_uses_tenant_prefixed_keys(
    auth_client,
    tenant_users,
    auth_user,
    database_urls,
    test_redis,
    monkeypatch,
) -> None:
    monkeypatch.setattr(settings, "database_url", database_urls["app"])
    token_a = await _login(
        auth_client,
        tenant_users.users[UserRole.OWNER],
    )
    token_b = await _login(auth_client, auth_user)
    client_a = await _create_client(
        auth_client,
        token_a,
        name=f"Cliente A {uuid4().hex[:6]}",
    )
    client_b = await _create_client(
        auth_client,
        token_b,
        name=f"Cliente B {uuid4().hex[:6]}",
    )
    client_b_id = UUID(str(client_b["id"]))

    engine = create_engine(database_urls["app"])
    factory = create_session_factory(engine)
    seen: list[tuple[UUID, list[UUID], bool]] = []

    async def handler(session, job: QueueJob) -> object:
        result = await session.scalars(select(Client.id))
        visible = list(result.all())
        foreign = await session.get(Client, client_b_id)
        seen.append((job.tenant_id, visible, foreign is None))
        return {"visible": len(visible)}

    try:
        await enqueue_job(
            test_redis,
            tenant_users.tenant_id,
            "test.isolation",
            {"probe": True},
            job_id="job-rls",
        )
        result = await queue_run_once(
            redis=test_redis,
            session_factory=factory,
            handlers={"test.isolation": handler},
            max_jobs=1,
        )
    finally:
        await engine.dispose()

    assert result.processed == 1
    assert result.succeeded == 1
    assert result.failed == 0
    assert len(seen) == 1
    tenant_id, visible, foreign_hidden = seen[0]
    assert tenant_id == tenant_users.tenant_id
    assert UUID(str(client_a["id"])) in visible
    assert client_b_id not in visible
    assert foreign_hidden is True

    keys = [
        key
        async for key in test_redis.scan_iter(match="tenant:*:queue:*")
    ]
    assert keys
    prefix = f"tenant:{tenant_users.tenant_id}:"
    assert all(str(key).startswith(prefix) for key in keys)
    assert await test_redis.get(
        queue_lock_key(tenant_users.tenant_id, "default", "job-rls")
    ) is None
    assert await test_redis.llen(
        queue_key(tenant_users.tenant_id, "default")
    ) == 0

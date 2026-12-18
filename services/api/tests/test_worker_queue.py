"""Testes unitários do worker de fila Redis (sem serviços externos)."""

import asyncio
from collections import deque
from collections.abc import AsyncIterator
from fnmatch import fnmatch
from uuid import UUID, uuid4

import pytest
from app.workers import queue as queue_module
from app.workers.queue import (
    QueueJob,
    QueueJobStatus,
    dead_letter_key,
    enqueue_job,
    process_next,
    queue_dedupe_key,
    queue_key,
    queue_lock_key,
    run_forever,
    run_once,
)

pytestmark = [pytest.mark.security]


class _FakeRedis:
    """Redis em memória cobrindo listas, locks, dedupe e SCAN."""

    def __init__(self) -> None:
        self.values: dict[str, str] = {}
        self.ttls: dict[str, int] = {}
        self.lists: dict[str, deque[str]] = {}
        self.set_calls: list[tuple[str, str, int | None]] = []

    async def set(
        self,
        key: str,
        value: str,
        *,
        nx: bool = False,
        ex: int | None = None,
    ) -> bool | None:
        self.set_calls.append((key, value, ex))
        if nx and (key in self.values or key in self.lists):
            return None
        self.values[key] = value
        if ex is not None:
            self.ttls[key] = ex
        return True

    async def eval(
        self,
        script: str,
        numkeys: int,
        key: str,
        token: str,
    ) -> int:
        del script, numkeys
        if self.values.get(key) == token:
            del self.values[key]
            self.ttls.pop(key, None)
            return 1
        return 0

    async def lpush(self, key: str, value: str) -> int:
        bucket = self.lists.setdefault(key, deque())
        bucket.appendleft(value)
        return len(bucket)

    async def rpush(self, key: str, value: str) -> int:
        bucket = self.lists.setdefault(key, deque())
        bucket.append(value)
        return len(bucket)

    async def rpop(self, key: str) -> str | None:
        bucket = self.lists.get(key)
        if not bucket:
            return None
        value = bucket.pop()
        if not bucket:
            del self.lists[key]
        return value

    async def delete(self, key: str) -> int:
        removed = 0
        if key in self.values:
            del self.values[key]
            self.ttls.pop(key, None)
            removed += 1
        if key in self.lists:
            del self.lists[key]
            removed += 1
        return removed

    async def scan_iter(
        self,
        match: str | None = None,
        count: int | None = None,
    ) -> AsyncIterator[str]:
        del count
        keys = sorted({*self.values, *self.lists})
        for key in keys:
            if match is None or fnmatch(key, match):
                yield key

    async def aclose(self) -> None:
        return None


class _FakeSession:
    def __init__(self) -> None:
        self.settings: dict[str, str] = {}
        self.commits = 0
        self.rollbacks = 0

    async def execute(
        self,
        statement: object,
        params: dict[str, object] | None = None,
    ) -> None:
        del statement
        if params and "setting" in params and "tenant_id" in params:
            self.settings[str(params["setting"])] = str(params["tenant_id"])

    async def commit(self) -> None:
        self.commits += 1

    async def rollback(self) -> None:
        self.rollbacks += 1


class _FakeSessionContext:
    def __init__(self, session: _FakeSession) -> None:
        self.session = session

    async def __aenter__(self) -> _FakeSession:
        return self.session

    async def __aexit__(self, *args: object) -> None:
        del args
        return None


class _FakeSessionFactory:
    def __init__(self) -> None:
        self.sessions: list[_FakeSession] = []

    def __call__(self) -> _FakeSessionContext:
        session = _FakeSession()
        self.sessions.append(session)
        return _FakeSessionContext(session)


def _envelope(
    *,
    job_id: str,
    tenant_id: UUID,
    job_type: str = "noop",
    attempts: int = 0,
    max_attempts: int = 3,
) -> str:
    return queue_module._serialize(
        QueueJob(
            id=job_id,
            tenant_id=tenant_id,
            type=job_type,
            payload={"x": 1},
            attempts=attempts,
            max_attempts=max_attempts,
        )
    )


async def test_enqueue_uses_tenant_prefix_and_dedupes() -> None:
    redis = _FakeRedis()
    tenant_id = uuid4()

    first_id = await enqueue_job(
        redis,  # type: ignore[arg-type]
        tenant_id,
        "noop",
        {"x": 1},
        job_id="job-1",
    )
    second_id = await enqueue_job(
        redis,  # type: ignore[arg-type]
        tenant_id,
        "noop",
        {"x": 2},
        job_id="job-1",
    )

    assert first_id == "job-1"
    assert second_id == "job-1"
    key = queue_key(tenant_id, "default")
    assert key == f"tenant:{tenant_id}:queue:default"
    assert len(redis.lists[key]) == 1
    dedupe = queue_dedupe_key(tenant_id, "default", "job-1")
    assert redis.ttls[dedupe] > 0
    assert all(item.startswith(f"tenant:{tenant_id}:") for item in redis.values)


async def test_process_next_sets_rls_tenant_and_releases_lock() -> None:
    redis = _FakeRedis()
    tenant_id = uuid4()
    factory = _FakeSessionFactory()
    seen: list[tuple[UUID, object]] = []

    async def handler(session: object, job: QueueJob) -> object:
        seen.append((job.tenant_id, session))
        return {"ok": True}

    await enqueue_job(
        redis,  # type: ignore[arg-type]
        tenant_id,
        "custom",
        job_id="job-ok",
    )
    result = await process_next(
        redis,  # type: ignore[arg-type]
        session_factory=factory,  # type: ignore[arg-type]
        handlers={"custom": handler},  # type: ignore[arg-type]
        lock_ttl_seconds=77,
    )

    assert result is not None
    assert result.status is QueueJobStatus.SUCCEEDED
    assert result.job_id == "job-ok"
    assert len(seen) == 1
    session = factory.sessions[0]
    assert session.settings["app.current_tenant_id"] == str(tenant_id)
    assert session.commits == 1
    assert session.rollbacks == 0
    lock_key = queue_lock_key(tenant_id, "default", "job-ok")
    assert lock_key not in redis.values
    assert any(
        key == lock_key and ttl == 77 for key, _, ttl in redis.set_calls
    )
    assert queue_key(tenant_id, "default") not in redis.lists
    assert all(item.startswith(f"tenant:{tenant_id}:") for item in redis.values)


async def test_tenant_mismatch_is_blocked_and_dead_lettered() -> None:
    redis = _FakeRedis()
    tenant_a = uuid4()
    tenant_b = uuid4()
    factory = _FakeSessionFactory()
    called = False

    async def handler(session: object, job: QueueJob) -> object:
        nonlocal called
        del session, job
        called = True
        return None

    raw = _envelope(job_id="evil", tenant_id=tenant_b)
    await redis.lpush(queue_key(tenant_a, "default"), raw)

    result = await process_next(
        redis,  # type: ignore[arg-type]
        session_factory=factory,  # type: ignore[arg-type]
        handlers={"noop": handler},  # type: ignore[arg-type]
    )

    assert not called
    assert result is not None
    assert result.status is QueueJobStatus.FAILED
    assert result.error == "Tenant do job diverge da fila"
    assert factory.sessions == []
    dead = dead_letter_key(tenant_a, "default")
    assert list(redis.lists[dead]) == [raw]
    assert queue_key(tenant_a, "default") not in redis.lists
    assert dead.startswith(f"tenant:{tenant_a}:")


async def test_handler_failure_retries_and_dead_letters_without_lock_leak() -> None:
    redis = _FakeRedis()
    tenant_id = uuid4()
    factory = _FakeSessionFactory()

    async def broken(session: object, job: QueueJob) -> object:
        del session, job
        raise RuntimeError("falhou")

    await enqueue_job(
        redis,  # type: ignore[arg-type]
        tenant_id,
        "broken",
        job_id="job-fail",
        max_attempts=2,
    )

    first = await process_next(
        redis,  # type: ignore[arg-type]
        session_factory=factory,  # type: ignore[arg-type]
        handlers={"broken": broken},  # type: ignore[arg-type]
    )
    assert first is not None
    assert first.status is QueueJobStatus.FAILED
    assert first.error is not None
    assert "RuntimeError" in first.error
    assert factory.sessions[0].rollbacks == 1
    assert queue_lock_key(tenant_id, "default", "job-fail") not in redis.values
    assert len(redis.lists[queue_key(tenant_id, "default")]) == 1
    assert dead_letter_key(tenant_id, "default") not in redis.lists

    second = await process_next(
        redis,  # type: ignore[arg-type]
        session_factory=factory,  # type: ignore[arg-type]
        handlers={"broken": broken},  # type: ignore[arg-type]
    )
    assert second is not None
    assert second.status is QueueJobStatus.FAILED
    assert dead_letter_key(tenant_id, "default") in redis.lists
    assert queue_key(tenant_id, "default") not in redis.lists
    assert queue_lock_key(tenant_id, "default", "job-fail") not in redis.values

    third = await process_next(
        redis,  # type: ignore[arg-type]
        session_factory=factory,  # type: ignore[arg-type]
        handlers={"broken": broken},  # type: ignore[arg-type]
    )
    assert third is None


async def test_unknown_job_type_goes_to_dead_letter() -> None:
    redis = _FakeRedis()
    tenant_id = uuid4()
    factory = _FakeSessionFactory()
    await enqueue_job(
        redis,  # type: ignore[arg-type]
        tenant_id,
        "desconhecido",
        job_id="job-unknown",
    )

    result = await process_next(
        redis,  # type: ignore[arg-type]
        session_factory=factory,  # type: ignore[arg-type]
    )

    assert result is not None
    assert result.status is QueueJobStatus.FAILED
    assert result.error == "Tipo de job desconhecido"
    assert factory.sessions == []
    assert dead_letter_key(tenant_id, "default") in redis.lists


async def test_busy_lock_requeues_and_skips() -> None:
    redis = _FakeRedis()
    tenant_id = uuid4()
    factory = _FakeSessionFactory()
    await enqueue_job(
        redis,  # type: ignore[arg-type]
        tenant_id,
        "noop",
        job_id="job-busy",
    )
    lock_key = queue_lock_key(tenant_id, "default", "job-busy")
    await redis.set(lock_key, "outro-worker", nx=True, ex=30)

    result = await process_next(
        redis,  # type: ignore[arg-type]
        session_factory=factory,  # type: ignore[arg-type]
    )

    assert result is not None
    assert result.status is QueueJobStatus.SKIPPED
    assert factory.sessions == []
    assert len(redis.lists[queue_key(tenant_id, "default")]) == 1
    assert redis.values[lock_key] == "outro-worker"


async def test_run_once_processes_batch_and_stops() -> None:
    redis = _FakeRedis()
    tenant_id = uuid4()
    factory = _FakeSessionFactory()
    for index in range(3):
        await enqueue_job(
            redis,  # type: ignore[arg-type]
            tenant_id,
            "noop",
            job_id=f"job-{index}",
        )

    first = await run_once(
        redis=redis,  # type: ignore[arg-type]
        session_factory=factory,  # type: ignore[arg-type]
        max_jobs=2,
    )
    assert first.processed == 2
    assert first.succeeded == 2
    assert first.failed == 0
    assert first.skipped == 0
    assert len(first.jobs) == 2

    second = await run_once(
        redis=redis,  # type: ignore[arg-type]
        session_factory=factory,  # type: ignore[arg-type]
        max_jobs=5,
    )
    assert second.processed == 1
    assert second.succeeded == 1

    empty = await run_once(
        redis=redis,  # type: ignore[arg-type]
        session_factory=factory,  # type: ignore[arg-type]
    )
    assert empty.processed == 0


async def test_run_forever_exits_gracefully_after_stop() -> None:
    redis = _FakeRedis()
    tenant_id = uuid4()
    factory = _FakeSessionFactory()
    stop = asyncio.Event()

    async def handler(session: object, job: QueueJob) -> object:
        del session, job
        stop.set()
        return None

    await enqueue_job(
        redis,  # type: ignore[arg-type]
        tenant_id,
        "custom",
        job_id="job-stop",
    )
    summary = await run_forever(
        redis=redis,  # type: ignore[arg-type]
        session_factory=factory,  # type: ignore[arg-type]
        handlers={"custom": handler},  # type: ignore[arg-type]
        poll_interval_seconds=60,
        stop_event=stop,
    )

    assert summary.processed == 1
    assert summary.succeeded == 1
    assert summary.failed == 0
    assert queue_key(tenant_id, "default") not in redis.lists


def test_invalid_queue_name_is_rejected() -> None:
    with pytest.raises(ValueError, match="Nome de fila"):
        queue_key(uuid4(), "fila:com:dois-pontos")
    with pytest.raises(ValueError, match="Nome de fila"):
        queue_key(uuid4(), "fila\n")


async def test_invalid_job_identifiers_are_rejected() -> None:
    redis = _FakeRedis()
    with pytest.raises(ValueError, match="Tipo de job"):
        await enqueue_job(
            redis,  # type: ignore[arg-type]
            uuid4(),
            "tipo com espaço",
        )
    with pytest.raises(ValueError, match="Job id"):
        await enqueue_job(
            redis,  # type: ignore[arg-type]
            uuid4(),
            "noop",
            job_id="job\nmalicioso",
        )

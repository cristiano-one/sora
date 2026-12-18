"""Testes unitários do scheduler de workers (sem APIs/serviços externos)."""

import asyncio
from dataclasses import dataclass
from typing import Any

import pytest
from app.core.config import Settings
from app.workers import scheduler

pytestmark = [pytest.mark.security]


class _FakeRedis:
    """Redis em memória com o mínimo usado por locks do scheduler."""

    def __init__(self) -> None:
        self.values: dict[str, str] = {}
        self.ttls: dict[str, int] = {}
        self.set_calls: list[tuple[str, str, int | None]] = []
        self.eval_calls = 0

    async def set(
        self,
        key: str,
        value: str,
        *,
        nx: bool = False,
        ex: int | None = None,
    ) -> bool | None:
        self.set_calls.append((key, value, ex))
        if nx and key in self.values:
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
        self.eval_calls += 1
        if self.values.get(key) == token:
            del self.values[key]
            self.ttls.pop(key, None)
            return 1
        return 0

    async def aclose(self) -> None:
        return None


@dataclass
class _WorkerResult:
    errors: int = 0


def test_scheduler_settings_have_safe_defaults() -> None:
    fields = Settings.model_fields
    assert fields["scheduler_interval_seconds"].default == 300
    assert fields["scheduler_lock_ttl_seconds"].default == 900
    assert fields["queue_poll_interval_seconds"].default == 5.0
    assert fields["queue_lock_ttl_seconds"].default == 60
    assert fields["queue_max_attempts"].default == 3
    assert fields["scheduler_run_once"].default is False
    assert fields["queue_run_once"].default is False


def test_jobs_by_name_rejects_unknown_job() -> None:
    with pytest.raises(ValueError, match="desconhecidos"):
        scheduler.jobs_by_name(["birthday_credits", "nao_existe"])


async def test_run_once_executes_jobs_and_releases_locks() -> None:
    redis = _FakeRedis()
    executed: list[str] = []

    async def first() -> object:
        executed.append("first")
        return _WorkerResult()

    async def second() -> object:
        executed.append("second")
        return _WorkerResult()

    result = await scheduler.run_once(
        jobs=(
            scheduler.SchedulerJob(name="first", runner=first),
            scheduler.SchedulerJob(name="second", runner=second),
        ),
        redis=redis,  # type: ignore[arg-type]
        lock_ttl_seconds=123,
    )

    assert executed == ["first", "second"]
    assert result.ok
    assert result.errors == 0
    assert result.skipped == 0
    assert [job.name for job in result.jobs] == ["first", "second"]
    assert redis.values == {}
    assert all(ttl == 123 for _, _, ttl in redis.set_calls)
    assert redis.eval_calls == 2


async def test_run_once_skips_when_lock_is_busy() -> None:
    redis = _FakeRedis()
    lock_key = scheduler.scheduler_lock_key("busy")
    await redis.set(lock_key, "outra-replica", nx=True, ex=60)
    called = False

    async def runner() -> object:
        nonlocal called
        called = True
        return _WorkerResult()

    result = await scheduler.run_once(
        jobs=(scheduler.SchedulerJob(name="busy", runner=runner),),
        redis=redis,  # type: ignore[arg-type]
    )

    assert not called
    assert result.ok
    assert result.skipped == 1
    assert result.jobs[0].skipped is True
    assert redis.values[lock_key] == "outra-replica"
    assert redis.eval_calls == 0


async def test_run_once_reports_runner_exception_and_releases_lock() -> None:
    redis = _FakeRedis()

    async def broken() -> object:
        raise RuntimeError("boom")

    result = await scheduler.run_once(
        jobs=(scheduler.SchedulerJob(name="broken", runner=broken),),
        redis=redis,  # type: ignore[arg-type]
    )

    assert not result.ok
    assert result.errors == 1
    job = result.jobs[0]
    assert job.ok is False
    assert job.error is not None
    assert "RuntimeError" in job.error
    assert redis.values == {}
    assert redis.eval_calls == 1


async def test_run_once_marks_worker_errors_as_failure() -> None:
    redis = _FakeRedis()

    async def partial() -> object:
        return _WorkerResult(errors=2)

    result = await scheduler.run_once(
        jobs=(scheduler.SchedulerJob(name="partial", runner=partial),),
        redis=redis,  # type: ignore[arg-type]
    )

    assert result.errors == 1
    assert result.jobs[0].ok is False
    assert result.jobs[0].result == _WorkerResult(errors=2)
    assert redis.values == {}


async def test_run_forever_stops_gracefully() -> None:
    redis = _FakeRedis()
    stop = asyncio.Event()
    calls = 0

    async def runner() -> object:
        nonlocal calls
        calls += 1
        stop.set()
        return _WorkerResult()

    summary = await scheduler.run_forever(
        interval_seconds=60,
        jobs=(scheduler.SchedulerJob(name="once", runner=runner),),
        stop_event=stop,
        redis=redis,  # type: ignore[arg-type]
    )

    assert calls == 1
    assert summary.cycles == 1
    assert summary.errors == 0
    assert summary.last is not None
    assert summary.last.ok
    assert redis.values == {}


def test_main_once_exits_nonzero_on_failure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def fake_run_once(**kwargs: Any) -> scheduler.SchedulerRunResult:
        del kwargs
        return scheduler.SchedulerRunResult(
            jobs=(
                scheduler.ScheduledJobResult(
                    name="birthday_credits",
                    ok=False,
                    error="falha",
                ),
            )
        )

    monkeypatch.setattr(scheduler, "run_once", fake_run_once)
    with pytest.raises(SystemExit) as exc:
        scheduler.main(["--once"])
    assert exc.value.code == 1


def test_main_once_success(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_run_once(**kwargs: Any) -> scheduler.SchedulerRunResult:
        del kwargs
        return scheduler.SchedulerRunResult(
            jobs=(
                scheduler.ScheduledJobResult(
                    name="automations",
                    ok=True,
                ),
            )
        )

    monkeypatch.setattr(scheduler, "run_once", fake_run_once)
    scheduler.main(["--once"])

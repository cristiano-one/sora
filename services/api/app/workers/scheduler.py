"""Scheduler periódico dos workers da Sora (sem cron externo).

Executa, em ciclos configuráveis, os workers idempotentes de créditos de
aniversário e automações/CRM. Cada job usa um lock Redis com TTL, liberado em
``finally``, para evitar execuções concorrentes entre réplicas do scheduler.

Uso:
    python -m app.workers.scheduler              # loop periódico
    python -m app.workers.scheduler --once       # execução única
    python -m app.workers.scheduler --interval 60
"""

from __future__ import annotations

import argparse
import asyncio
import contextlib
import logging
import signal
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from typing import Any

from app.core.config import settings
from app.core.locks import acquire_lock, release_lock
from app.core.redis import create_redis
from app.workers import automations, birthday_credits
from redis.asyncio import Redis

logger = logging.getLogger(__name__)

JobRunner = Callable[[], Awaitable[object]]


@dataclass(frozen=True)
class SchedulerJob:
    """Job executado pelo scheduler."""

    name: str
    runner: JobRunner


@dataclass(frozen=True)
class ScheduledJobResult:
    """Resultado de um job em um ciclo do scheduler."""

    name: str
    ok: bool
    skipped: bool = False
    error: str | None = None
    result: object | None = None


@dataclass(frozen=True)
class SchedulerRunResult:
    """Resultado agregado de um ciclo completo do scheduler."""

    jobs: tuple[ScheduledJobResult, ...] = ()

    @property
    def errors(self) -> int:
        return sum(1 for job in self.jobs if not job.ok)

    @property
    def skipped(self) -> int:
        return sum(1 for job in self.jobs if job.skipped)

    @property
    def ok(self) -> bool:
        return self.errors == 0


@dataclass(frozen=True)
class SchedulerLoopResult:
    """Resumo do loop até o encerramento gracioso."""

    cycles: int
    errors: int
    last: SchedulerRunResult | None = None


def default_jobs() -> tuple[SchedulerJob, ...]:
    """Jobs registrados por padrão, resolvidos em tempo de execução."""
    return (
        SchedulerJob(
            name="birthday_credits",
            runner=birthday_credits.run_all,
        ),
        SchedulerJob(
            name="automations",
            runner=automations.run_all,
        ),
    )


def jobs_by_name(names: Sequence[str] | None = None) -> tuple[SchedulerJob, ...]:
    """Resolve a lista de jobs a executar a partir dos nomes configurados."""
    registry = {job.name: job for job in default_jobs()}
    if not names:
        configured = [
            item.strip()
            for item in settings.scheduler_jobs.split(",")
            if item.strip()
        ]
        selected = configured or list(registry)
    else:
        selected = [name.strip() for name in names if name.strip()]
    unknown = [name for name in selected if name not in registry]
    if unknown:
        raise ValueError(f"Jobs desconhecidos: {', '.join(unknown)}")
    return tuple(registry[name] for name in selected)


def scheduler_lock_key(job_name: str) -> str:
    """Chave de coordenação global (não contém dados de tenant)."""
    return f"scheduler:lock:{job_name}"


def _result_errors(result: object) -> int:
    value = getattr(result, "errors", 0)
    if isinstance(value, int):
        return max(0, value)
    return 0


async def _run_job(
    redis: Redis,
    job: SchedulerJob,
    *,
    lock_ttl_seconds: int,
) -> ScheduledJobResult:
    key = scheduler_lock_key(job.name)
    try:
        token = await acquire_lock(redis, key, ttl_seconds=lock_ttl_seconds)
    except Exception as exc:
        logger.exception("scheduler: falha ao adquirir lock job=%s", job.name)
        return ScheduledJobResult(
            name=job.name,
            ok=False,
            error=f"{type(exc).__name__}: {str(exc)[:200]}",
        )
    if token is None:
        logger.warning(
            "scheduler: job=%s ignorado (execução em andamento)",
            job.name,
        )
        return ScheduledJobResult(name=job.name, ok=True, skipped=True)

    try:
        result = await job.runner()
        errors = _result_errors(result)
        if errors:
            logger.warning(
                "scheduler: job=%s finalizou com %s erro(s)",
                job.name,
                errors,
            )
            return ScheduledJobResult(
                name=job.name,
                ok=False,
                error=f"{errors} erro(s) no job",
                result=result,
            )
        logger.info("scheduler: job=%s concluído com sucesso", job.name)
        return ScheduledJobResult(name=job.name, ok=True, result=result)
    except Exception as exc:
        logger.exception("scheduler: falha no job=%s", job.name)
        return ScheduledJobResult(
            name=job.name,
            ok=False,
            error=f"{type(exc).__name__}: {str(exc)[:200]}",
        )
    finally:
        try:
            await release_lock(redis, key, token)
        except Exception:
            # O TTL garante a expiração mesmo se a liberação falhar.
            logger.exception("scheduler: falha ao liberar lock job=%s", job.name)


async def run_once(
    *,
    jobs: Sequence[SchedulerJob] | None = None,
    redis: Redis | None = None,
    lock_ttl_seconds: int | None = None,
) -> SchedulerRunResult:
    """Executa todos os jobs uma única vez, com lock por job."""
    selected = tuple(jobs) if jobs is not None else jobs_by_name()
    ttl = max(
        1,
        int(
            lock_ttl_seconds
            if lock_ttl_seconds is not None
            else settings.scheduler_lock_ttl_seconds
        ),
    )
    owned_redis = redis is None
    client = redis if redis is not None else create_redis(settings.redis_url)
    results: list[ScheduledJobResult] = []
    try:
        for job in selected:
            results.append(
                await _run_job(client, job, lock_ttl_seconds=ttl),
            )
    finally:
        if owned_redis:
            await client.aclose()
    return SchedulerRunResult(tuple(results))


async def run_all(**kwargs: Any) -> SchedulerRunResult:
    """Alias compatível com os demais workers (execução única)."""
    return await run_once(**kwargs)


async def run_forever(
    *,
    interval_seconds: float | None = None,
    jobs: Sequence[SchedulerJob] | None = None,
    stop_event: asyncio.Event | None = None,
    run_on_start: bool | None = None,
    redis: Redis | None = None,
    lock_ttl_seconds: int | None = None,
) -> SchedulerLoopResult:
    """Executa ciclos periódicos até o evento de parada ser sinalizado."""
    interval = float(
        interval_seconds
        if interval_seconds is not None
        else settings.scheduler_interval_seconds
    )
    if interval <= 0:
        raise ValueError("interval_seconds deve ser positivo")
    stop = stop_event if stop_event is not None else asyncio.Event()
    should_run_first = (
        settings.scheduler_run_on_start
        if run_on_start is None
        else run_on_start
    )
    owned_redis = redis is None
    client = redis if redis is not None else create_redis(settings.redis_url)
    cycles = 0
    errors = 0
    last: SchedulerRunResult | None = None
    first_cycle = True
    try:
        while not stop.is_set():
            if should_run_first or not first_cycle:
                last = await run_once(
                    jobs=jobs,
                    redis=client,
                    lock_ttl_seconds=lock_ttl_seconds,
                )
                cycles += 1
                errors += last.errors
                logger.info(
                    "scheduler ciclo=%s jobs=%s erros=%s",
                    cycles,
                    len(last.jobs),
                    last.errors,
                )
            first_cycle = False
            if stop.is_set():
                break
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(stop.wait(), timeout=interval)
    finally:
        if owned_redis:
            await client.aclose()
    return SchedulerLoopResult(cycles=cycles, errors=errors, last=last)


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Scheduler periódico dos workers da Sora",
    )
    parser.add_argument(
        "--once",
        action="store_true",
        help="Executa um único ciclo e encerra",
    )
    parser.add_argument(
        "--interval",
        type=float,
        default=None,
        help="Intervalo entre ciclos em segundos",
    )
    parser.add_argument(
        "--jobs",
        default=None,
        help="Lista separada por vírgula (birthday_credits,automations)",
    )
    parser.add_argument(
        "--lock-ttl",
        type=int,
        default=None,
        help="TTL em segundos dos locks Redis",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> None:
    """Ponto de entrada CLI: ``python -m app.workers.scheduler``."""
    logging.basicConfig(level=logging.INFO)
    parser = _build_parser()
    args = parser.parse_args(argv)
    try:
        selected = jobs_by_name(
            [item for item in args.jobs.split(",") if item.strip()]
            if args.jobs
            else None
        )
    except ValueError as exc:
        parser.error(str(exc))

    if args.once or settings.scheduler_run_once:
        result = asyncio.run(
            run_once(
                jobs=selected,
                lock_ttl_seconds=args.lock_ttl,
            )
        )
        logger.info(
            "scheduler finalizado jobs=%s erros=%s ignorados=%s",
            len(result.jobs),
            result.errors,
            result.skipped,
        )
        if result.errors:
            raise SystemExit(1)
        return

    async def _serve() -> SchedulerLoopResult:
        stop = asyncio.Event()
        loop = asyncio.get_running_loop()
        for sig in (signal.SIGINT, signal.SIGTERM):
            with contextlib.suppress(NotImplementedError):
                loop.add_signal_handler(sig, stop.set)
        return await run_forever(
            interval_seconds=args.interval,
            jobs=selected,
            stop_event=stop,
            lock_ttl_seconds=args.lock_ttl,
        )

    loop_result = asyncio.run(_serve())
    logger.info(
        "scheduler encerrado ciclos=%s erros=%s",
        loop_result.cycles,
        loop_result.errors,
    )


if __name__ == "__main__":
    main()

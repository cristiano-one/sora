"""Worker de fila assíncrona em Redis (tenant-scoped e idempotente).

A fila usa listas Redis sempre prefixadas com ``tenant:{tenant_id}:`` e não
depende de bibliotecas externas (Celery/ARQ). O worker descobre as filas dos
tenants via ``SCAN``, aplica o contexto RLS do tenant antes de chamar o
handler, usa lock por job com TTL (liberado em ``finally``) e move execuções
permanentemente inválidas para a dead-letter list do próprio tenant.

Uso:
    python -m app.workers.queue              # loop contínuo
    python -m app.workers.queue --once       # processa um lote e encerra
"""

from __future__ import annotations

import argparse
import asyncio
import contextlib
import json
import logging
import re
import signal
from collections.abc import Awaitable, Callable, Mapping, Sequence
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime
from enum import StrEnum
from typing import Any, cast
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from app.core.config import settings
from app.core.locks import acquire_lock, release_lock
from app.core.redis import create_redis, tenant_key
from app.db.rls import set_tenant_context
from app.db.session import create_engine, create_session_factory
from app.modules.ai.service import create_birthday_credits
from app.modules.automations.service import run_due, schedule_winback_runs
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
)

logger = logging.getLogger(__name__)

_QUEUE_NAME_PATTERN = re.compile(r"^[A-Za-z0-9_.-]+$")
_JOB_IDENTIFIER_PATTERN = re.compile(r"^[A-Za-z0-9_.:-]{1,128}$")


class QueueJobStatus(StrEnum):
    """Resultado do processamento de um job."""

    SUCCEEDED = "SUCCEEDED"
    FAILED = "FAILED"
    SKIPPED = "SKIPPED"


@dataclass(frozen=True)
class QueueJob:
    """Envelope de um job da fila."""

    id: str
    tenant_id: UUID
    type: str
    payload: dict[str, Any] = field(default_factory=dict)
    attempts: int = 0
    max_attempts: int = 3
    enqueued_at: str = field(
        default_factory=lambda: datetime.now(UTC).isoformat()
    )


JobHandler = Callable[[AsyncSession, QueueJob], Awaitable[object]]


@dataclass(frozen=True)
class QueueJobResult:
    """Resultado do processamento de uma tentativa de job."""

    job_id: str | None
    tenant_id: UUID | None
    status: QueueJobStatus
    error: str | None = None


@dataclass(frozen=True)
class QueueRunResult:
    """Resultado agregado de um lote/ciclo do worker."""

    processed: int = 0
    succeeded: int = 0
    failed: int = 0
    skipped: int = 0
    jobs: tuple[QueueJobResult, ...] = ()

    @property
    def errors(self) -> int:
        return self.failed


def _validate_queue_name(queue_name: str) -> str:
    if not _QUEUE_NAME_PATTERN.fullmatch(queue_name):
        raise ValueError("Nome de fila inválido")
    return queue_name


def _validate_identifier(value: str, *, label: str) -> str:
    if not _JOB_IDENTIFIER_PATTERN.fullmatch(value):
        raise ValueError(f"{label} inválido")
    return value


def _resolved_queue_name(queue_name: str | None) -> str:
    return _validate_queue_name(queue_name or settings.worker_queue_name)


def queue_key(tenant_id: UUID, queue_name: str) -> str:
    """Chave da lista principal da fila do tenant."""
    return tenant_key(tenant_id, "queue", _validate_queue_name(queue_name))


def dead_letter_key(tenant_id: UUID, queue_name: str) -> str:
    """Chave da dead-letter list do tenant."""
    return tenant_key(
        tenant_id,
        "queue",
        _validate_queue_name(queue_name),
        "dead",
    )


def queue_lock_key(tenant_id: UUID, queue_name: str, job_id: str) -> str:
    """Chave do lock Redis de um job, sempre prefixada pelo tenant."""
    return tenant_key(
        tenant_id,
        "queue",
        _validate_queue_name(queue_name),
        "lock",
        job_id,
    )


def queue_dedupe_key(tenant_id: UUID, queue_name: str, job_id: str) -> str:
    """Chave de deduplicação de enfileiramento por tenant."""
    return tenant_key(
        tenant_id,
        "queue",
        _validate_queue_name(queue_name),
        "dedupe",
        job_id,
    )


def _serialize(job: QueueJob) -> str:
    return json.dumps(
        {
            "id": job.id,
            "tenant_id": str(job.tenant_id),
            "type": job.type,
            "payload": job.payload,
            "attempts": job.attempts,
            "max_attempts": job.max_attempts,
            "enqueued_at": job.enqueued_at,
        },
        separators=(",", ":"),
        sort_keys=True,
    )


def _parse_int(
    value: object,
    *,
    default: int,
    minimum: int,
) -> int:
    if isinstance(value, bool) or value is None:
        return default
    if isinstance(value, int):
        return max(minimum, value)
    if isinstance(value, str):
        try:
            return max(minimum, int(value))
        except ValueError as exc:
            raise ValueError("Inteiro inválido no job") from exc
    raise ValueError("Inteiro inválido no job")


def _deserialize(raw: str) -> QueueJob:
    data = json.loads(raw)
    if not isinstance(data, dict):
        raise ValueError("Envelope de job inválido")
    job_id = data.get("id")
    job_type = data.get("type")
    raw_tenant = data.get("tenant_id")
    payload = data.get("payload", {})
    if not isinstance(job_id, str) or not job_id:
        raise ValueError("Job sem id")
    if not isinstance(job_type, str) or not job_type:
        raise ValueError("Job sem tipo")
    if not isinstance(raw_tenant, str):
        raise ValueError("Job sem tenant")
    tenant_id = UUID(raw_tenant)
    if not isinstance(payload, dict):
        raise ValueError("Payload inválido")
    safe_payload: dict[str, Any] = {
        str(key): value for key, value in payload.items()
    }
    enqueued_at = data.get("enqueued_at")
    if not isinstance(enqueued_at, str):
        enqueued_at = datetime.now(UTC).isoformat()
    return QueueJob(
        id=job_id,
        tenant_id=tenant_id,
        type=job_type,
        payload=safe_payload,
        attempts=_parse_int(data.get("attempts"), default=0, minimum=0),
        max_attempts=_parse_int(
            data.get("max_attempts"),
            default=3,
            minimum=1,
        ),
        enqueued_at=enqueued_at,
    )


async def enqueue_job(
    redis: Redis,
    tenant_id: UUID,
    job_type: str,
    payload: dict[str, Any] | None = None,
    *,
    queue_name: str | None = None,
    job_id: str | None = None,
    max_attempts: int | None = None,
    dedupe: bool = True,
    dedupe_ttl_seconds: int | None = None,
) -> str:
    """Enfileira um job no tenant (LPUSH/RPOP = FIFO), com dedupe opcional."""
    qname = _resolved_queue_name(queue_name)
    clean_type = job_type.strip()
    if not clean_type:
        raise ValueError("Tipo de job vazio")
    _validate_identifier(clean_type, label="Tipo de job")
    identifier = _validate_identifier(job_id or uuid4().hex, label="Job id")
    attempts_limit = max(
        1,
        int(
            max_attempts
            if max_attempts is not None
            else settings.queue_max_attempts
        ),
    )
    job = QueueJob(
        id=identifier,
        tenant_id=tenant_id,
        type=clean_type,
        payload=dict(payload or {}),
        max_attempts=attempts_limit,
    )
    raw = _serialize(job)
    key = queue_key(tenant_id, qname)
    dedupe_key = queue_dedupe_key(tenant_id, qname, identifier) if dedupe else None
    dedupe_inserted = False
    if dedupe_key is not None:
        ttl = max(
            1,
            int(
                dedupe_ttl_seconds
                if dedupe_ttl_seconds is not None
                else settings.queue_dedupe_ttl_seconds
            ),
        )
        acquired = await redis.set(dedupe_key, identifier, nx=True, ex=ttl)
        if not acquired:
            return identifier
        dedupe_inserted = True
    try:
        await cast(Awaitable[object], redis.lpush(key, raw))
    except Exception:
        if dedupe_inserted and dedupe_key is not None:
            with contextlib.suppress(Exception):
                await cast(Awaitable[object], redis.delete(dedupe_key))
        raise
    return identifier


async def _handle_noop(session: AsyncSession, job: QueueJob) -> object:
    del session, job
    return {"ok": True}


async def _handle_birthday_credits(
    session: AsyncSession,
    job: QueueJob,
) -> object:
    result = await create_birthday_credits(
        session,
        tenant_id=job.tenant_id,
    )
    return {"created": result.created}


async def _handle_automations(
    session: AsyncSession,
    job: QueueJob,
) -> object:
    today = datetime.now(
        ZoneInfo(settings.default_tenant_timezone)
    ).date()
    await schedule_winback_runs(
        session,
        tenant_id=job.tenant_id,
        today=today,
    )
    result = await run_due(session, tenant_id=job.tenant_id)
    return result


DEFAULT_HANDLERS: dict[str, JobHandler] = {
    "noop": _handle_noop,
    "ping": _handle_noop,
    "birthday_credits": _handle_birthday_credits,
    "birthday_credits.run": _handle_birthday_credits,
    "automations": _handle_automations,
    "automations.run": _handle_automations,
}


def _handler_map(
    handlers: Mapping[str, JobHandler] | None,
) -> dict[str, JobHandler]:
    merged = dict(DEFAULT_HANDLERS)
    if handlers:
        merged.update(handlers)
    return merged


def _tenant_from_key(key: str, queue_name: str) -> UUID | None:
    prefix = "tenant:"
    suffix = f":queue:{queue_name}"
    if not key.startswith(prefix) or not key.endswith(suffix):
        return None
    middle = key[len(prefix) : -len(suffix)]
    try:
        return UUID(middle)
    except ValueError:
        return None


async def _queue_keys(redis: Redis, queue_name: str) -> list[str]:
    pattern = f"tenant:*:queue:{queue_name}"
    keys: list[str] = []
    async for raw_key in redis.scan_iter(match=pattern, count=100):
        key = (
            raw_key.decode()
            if isinstance(raw_key, bytes)
            else str(raw_key)
        )
        keys.append(key)
    keys.sort()
    return keys


async def _dead_letter(
    redis: Redis,
    tenant_id: UUID,
    queue_name: str,
    raw: str,
) -> None:
    await cast(
        Awaitable[object],
        redis.rpush(dead_letter_key(tenant_id, queue_name), raw),
    )


async def _requeue(
    redis: Redis,
    tenant_id: UUID,
    queue_name: str,
    raw: str,
) -> None:
    await cast(
        Awaitable[object],
        redis.lpush(queue_key(tenant_id, queue_name), raw),
    )


async def _execute_handler(
    factory: async_sessionmaker[AsyncSession],
    handler: JobHandler,
    job: QueueJob,
) -> object:
    async with factory() as session:
        await set_tenant_context(session, job.tenant_id)
        try:
            result = await handler(session, job)
            await session.commit()
        except Exception:
            await session.rollback()
            raise
    return result


def _error_label(exc: Exception) -> str:
    message = str(exc).strip()
    if message:
        return f"{type(exc).__name__}: {message[:240]}"
    return type(exc).__name__


async def _fail_job(
    redis: Redis,
    *,
    queue_name: str,
    source_key: str,
    job: QueueJob,
    raw: str,
    error: str,
    permanent: bool,
) -> QueueJobResult:
    del source_key
    attempts = job.attempts + 1
    if permanent or attempts >= job.max_attempts:
        await _dead_letter(redis, job.tenant_id, queue_name, raw)
        logger.warning(
            "queue: job=%s tenant=%s enviado para dead-letter erro=%s",
            job.id,
            job.tenant_id,
            error,
        )
        return QueueJobResult(
            job_id=job.id,
            tenant_id=job.tenant_id,
            status=QueueJobStatus.FAILED,
            error=error,
        )
    retry = replace(job, attempts=attempts)
    await _requeue(redis, job.tenant_id, queue_name, _serialize(retry))
    logger.warning(
        "queue: job=%s tenant=%s tentativa=%s/%s erro=%s",
        job.id,
        job.tenant_id,
        attempts,
        job.max_attempts,
        error,
    )
    return QueueJobResult(
        job_id=job.id,
        tenant_id=job.tenant_id,
        status=QueueJobStatus.FAILED,
        error=error,
    )


async def _process_raw(
    redis: Redis,
    *,
    queue_name: str,
    source_key: str,
    raw_value: object,
    session_factory: async_sessionmaker[AsyncSession],
    handlers: Mapping[str, JobHandler],
    lock_ttl_seconds: int,
) -> QueueJobResult:
    raw = (
        raw_value.decode()
        if isinstance(raw_value, bytes)
        else str(raw_value)
    )
    key_tenant = _tenant_from_key(source_key, queue_name)
    if key_tenant is None:
        logger.warning("queue: chave de fila inválida ignorada")
        return QueueJobResult(
            job_id=None,
            tenant_id=None,
            status=QueueJobStatus.FAILED,
            error="Chave de fila inválida",
        )
    try:
        job = _deserialize(raw)
    except (ValueError, TypeError, json.JSONDecodeError) as exc:
        await _dead_letter(redis, key_tenant, queue_name, raw)
        logger.warning(
            "queue: envelope inválido tenant=%s erro=%s",
            key_tenant,
            type(exc).__name__,
        )
        return QueueJobResult(
            job_id=None,
            tenant_id=key_tenant,
            status=QueueJobStatus.FAILED,
            error="Envelope de job inválido",
        )
    if job.tenant_id != key_tenant:
        await _dead_letter(redis, key_tenant, queue_name, raw)
        logger.warning(
            "queue: job=%s tenant divergente da fila (bloqueado)",
            job.id,
        )
        return QueueJobResult(
            job_id=job.id,
            tenant_id=key_tenant,
            status=QueueJobStatus.FAILED,
            error="Tenant do job diverge da fila",
        )
    handler = handlers.get(job.type)
    if handler is None:
        await _dead_letter(redis, job.tenant_id, queue_name, raw)
        logger.warning(
            "queue: job=%s tipo desconhecido=%s",
            job.id,
            job.type,
        )
        return QueueJobResult(
            job_id=job.id,
            tenant_id=job.tenant_id,
            status=QueueJobStatus.FAILED,
            error="Tipo de job desconhecido",
        )

    lock_key = queue_lock_key(job.tenant_id, queue_name, job.id)
    try:
        token = await acquire_lock(
            redis,
            lock_key,
            ttl_seconds=lock_ttl_seconds,
        )
    except Exception as exc:
        logger.exception("queue: falha ao adquirir lock job=%s", job.id)
        await _requeue(redis, job.tenant_id, queue_name, raw)
        return QueueJobResult(
            job_id=job.id,
            tenant_id=job.tenant_id,
            status=QueueJobStatus.SKIPPED,
            error=_error_label(exc),
        )
    if token is None:
        await _requeue(redis, job.tenant_id, queue_name, raw)
        logger.warning(
            "queue: job=%s ignorado (lock ocupado)",
            job.id,
        )
        return QueueJobResult(
            job_id=job.id,
            tenant_id=job.tenant_id,
            status=QueueJobStatus.SKIPPED,
            error="Lock ocupado",
        )

    try:
        try:
            await _execute_handler(session_factory, handler, job)
        except Exception as exc:
            logger.exception(
                "queue: falha ao processar job=%s tenant=%s",
                job.id,
                job.tenant_id,
            )
            return await _fail_job(
                redis,
                queue_name=queue_name,
                source_key=source_key,
                job=job,
                raw=raw,
                error=_error_label(exc),
                permanent=False,
            )
        logger.info(
            "queue: job=%s tenant=%s tipo=%s concluído",
            job.id,
            job.tenant_id,
            job.type,
        )
        return QueueJobResult(
            job_id=job.id,
            tenant_id=job.tenant_id,
            status=QueueJobStatus.SUCCEEDED,
        )
    finally:
        with contextlib.suppress(Exception):
            await release_lock(redis, lock_key, token)


async def process_next(
    redis: Redis,
    *,
    queue_name: str | None = None,
    session_factory: async_sessionmaker[AsyncSession] | None = None,
    handlers: Mapping[str, JobHandler] | None = None,
    lock_ttl_seconds: int | None = None,
) -> QueueJobResult | None:
    """Processa no máximo um job (FIFO) das filas dos tenants."""
    qname = _resolved_queue_name(queue_name)
    ttl = max(
        1,
        int(
            lock_ttl_seconds
            if lock_ttl_seconds is not None
            else settings.queue_lock_ttl_seconds
        ),
    )
    merged_handlers = _handler_map(handlers)
    owned_engine: AsyncEngine | None = None
    factory = session_factory
    if factory is None:
        owned_engine = create_engine(settings.database_url)
        factory = create_session_factory(owned_engine)
    try:
        for key in await _queue_keys(redis, qname):
            raw = await cast(
                Awaitable[str | bytes | None],
                redis.rpop(key),
            )
            if raw is None:
                continue
            return await _process_raw(
                redis,
                queue_name=qname,
                source_key=key,
                raw_value=raw,
                session_factory=factory,
                handlers=merged_handlers,
                lock_ttl_seconds=ttl,
            )
        return None
    finally:
        if owned_engine is not None:
            await owned_engine.dispose()


async def run_once(
    *,
    queue_name: str | None = None,
    redis: Redis | None = None,
    session_factory: async_sessionmaker[AsyncSession] | None = None,
    handlers: Mapping[str, JobHandler] | None = None,
    max_jobs: int | None = None,
    stop_event: asyncio.Event | None = None,
) -> QueueRunResult:
    """Processa um lote de jobs e encerra (ou retorna fila vazia)."""
    qname = _resolved_queue_name(queue_name)
    limit = max(
        0,
        int(
            max_jobs
            if max_jobs is not None
            else settings.queue_batch_size
        ),
    )
    if limit == 0:
        return QueueRunResult()
    owned_redis = redis is None
    client = redis if redis is not None else create_redis(settings.redis_url)
    owned_engine: AsyncEngine | None = None
    factory = session_factory
    if factory is None:
        owned_engine = create_engine(settings.database_url)
        factory = create_session_factory(owned_engine)
    processed = succeeded = failed = skipped = 0
    jobs: list[QueueJobResult] = []
    try:
        for _ in range(limit):
            if stop_event is not None and stop_event.is_set():
                break
            item = await process_next(
                client,
                queue_name=qname,
                session_factory=factory,
                handlers=handlers,
            )
            if item is None:
                break
            jobs.append(item)
            processed += 1
            if item.status is QueueJobStatus.SUCCEEDED:
                succeeded += 1
            elif item.status is QueueJobStatus.FAILED:
                failed += 1
            else:
                skipped += 1
            if item.status is QueueJobStatus.SKIPPED:
                break
    finally:
        if owned_engine is not None:
            await owned_engine.dispose()
        if owned_redis:
            await client.aclose()
    return QueueRunResult(
        processed=processed,
        succeeded=succeeded,
        failed=failed,
        skipped=skipped,
        jobs=tuple(jobs),
    )


async def run_forever(
    *,
    queue_name: str | None = None,
    poll_interval_seconds: float | None = None,
    redis: Redis | None = None,
    session_factory: async_sessionmaker[AsyncSession] | None = None,
    handlers: Mapping[str, JobHandler] | None = None,
    max_jobs: int | None = None,
    stop_event: asyncio.Event | None = None,
) -> QueueRunResult:
    """Consome filas continuamente até o encerramento gracioso."""
    qname = _resolved_queue_name(queue_name)
    interval = float(
        poll_interval_seconds
        if poll_interval_seconds is not None
        else settings.queue_poll_interval_seconds
    )
    if interval <= 0:
        raise ValueError("poll_interval_seconds deve ser positivo")
    stop = stop_event if stop_event is not None else asyncio.Event()
    owned_redis = redis is None
    client = redis if redis is not None else create_redis(settings.redis_url)
    owned_engine: AsyncEngine | None = None
    factory = session_factory
    if factory is None:
        owned_engine = create_engine(settings.database_url)
        factory = create_session_factory(owned_engine)
    processed = succeeded = failed = skipped = 0
    try:
        while not stop.is_set():
            cycle = await run_once(
                queue_name=qname,
                redis=client,
                session_factory=factory,
                handlers=handlers,
                max_jobs=max_jobs,
                stop_event=stop,
            )
            processed += cycle.processed
            succeeded += cycle.succeeded
            failed += cycle.failed
            skipped += cycle.skipped
            if stop.is_set():
                break
            if cycle.succeeded == 0:
                with contextlib.suppress(TimeoutError):
                    await asyncio.wait_for(stop.wait(), timeout=interval)
    finally:
        if owned_engine is not None:
            await owned_engine.dispose()
        if owned_redis:
            await client.aclose()
    return QueueRunResult(
        processed=processed,
        succeeded=succeeded,
        failed=failed,
        skipped=skipped,
    )


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Worker de fila assíncrona da Sora (Redis)",
    )
    parser.add_argument(
        "--once",
        action="store_true",
        help="Processa um lote e encerra",
    )
    parser.add_argument(
        "--queue-name",
        default=None,
        help="Nome da fila (padrão: WORKER_QUEUE_NAME)",
    )
    parser.add_argument(
        "--poll-interval",
        type=float,
        default=None,
        help="Intervalo de polling em segundos",
    )
    parser.add_argument(
        "--max-jobs",
        type=int,
        default=None,
        help="Máximo de jobs por ciclo",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> None:
    """Ponto de entrada CLI: ``python -m app.workers.queue``."""
    logging.basicConfig(level=logging.INFO)
    parser = _build_parser()
    args = parser.parse_args(argv)
    try:
        queue_name = _resolved_queue_name(args.queue_name)
    except ValueError as exc:
        parser.error(str(exc))

    if args.once or settings.queue_run_once:
        result = asyncio.run(
            run_once(
                queue_name=queue_name,
                max_jobs=args.max_jobs,
            )
        )
        logger.info(
            "queue finalizado processados=%s sucesso=%s falhas=%s",
            result.processed,
            result.succeeded,
            result.failed,
        )
        if result.failed:
            raise SystemExit(1)
        return

    async def _serve() -> QueueRunResult:
        stop = asyncio.Event()
        loop = asyncio.get_running_loop()
        for sig in (signal.SIGINT, signal.SIGTERM):
            with contextlib.suppress(NotImplementedError):
                loop.add_signal_handler(sig, stop.set)
        return await run_forever(
            queue_name=queue_name,
            poll_interval_seconds=args.poll_interval,
            max_jobs=args.max_jobs,
            stop_event=stop,
        )

    total = asyncio.run(_serve())
    logger.info(
        "queue encerrado processados=%s sucesso=%s falhas=%s",
        total.processed,
        total.succeeded,
        total.failed,
    )


if __name__ == "__main__":
    main()

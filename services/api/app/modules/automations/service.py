"""Motor de automações de relacionamento (WhatsApp)."""

from datetime import UTC, date, datetime, timedelta
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from app.core.config import settings
from app.core.whatsapp import send_whatsapp_message
from app.db.rls import set_tenant_context
from app.models import (
    Appointment,
    AppointmentStatus,
    AutomationRule,
    AutomationRun,
    AutomationRunStatus,
    AutomationTrigger,
    Client,
    Tenant,
)
from app.modules.whatsapp.service import get_credentials_for_tenant
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

DEFAULT_RULES: list[dict[str, object]] = [
    {
        "trigger": AutomationTrigger.BOOKING_CONFIRMATION,
        "name": "Confirmação de agendamento",
        "delay_minutes": 0,
        "template": (
            "Oi {first_name}! Seu horário de {service} foi reservado para "
            "{date} às {time}. Até lá!"
        ),
    },
    {
        "trigger": AutomationTrigger.REMINDER_24H,
        "name": "Lembrete 24h",
        "delay_minutes": -24 * 60,
        "template": (
            "Lembrete: {first_name}, amanhã às {time} você tem {service} "
            "com {collaborator}. Podemos confirmar?"
        ),
    },
    {
        "trigger": AutomationTrigger.REMINDER_2H,
        "name": "Lembrete 2h",
        "delay_minutes": -2 * 60,
        "template": (
            "{first_name}, seu atendimento de {service} é hoje às {time}. "
            "Te esperamos!"
        ),
    },
    {
        "trigger": AutomationTrigger.CHECKIN_REMINDER,
        "name": "Lembrete de check-in",
        "delay_minutes": -60,
        "template": (
            "Oi {first_name}! Seu atendimento de {service} é hoje às {time}. "
            "Quando chegar, faça seu check-in por aqui: {checkin_url}"
        ),
    },
    {
        "trigger": AutomationTrigger.POST_SERVICE,
        "name": "Pós-atendimento",
        "delay_minutes": 24 * 60,
        "template": (
            "Oi {first_name}! Como foi seu atendimento de {service}? "
            "Sua opinião ajuda a cuidarmos cada vez melhor."
        ),
    },
    {
        "trigger": AutomationTrigger.WINBACK_60D,
        "name": "Recuperação 60 dias",
        "delay_minutes": 0,
        "template": (
            "Sentimos sua falta, {first_name}! Que tal marcar um novo "
            "atendimento? Estamos à disposição."
        ),
    },
    {
        "trigger": AutomationTrigger.BIRTHDAY,
        "name": "Aniversário",
        "delay_minutes": 0,
        "template": (
            "Feliz aniversário, {first_name}! Preparamos um carinho especial "
            "para você."
        ),
    },
]


class AutomationNotFoundError(Exception):
    """Régua/execução inexistente."""


async def ensure_default_rules(
    session: AsyncSession,
    *,
    tenant_id: UUID,
) -> list[AutomationRule]:
    existing = list(
        (
            await session.scalars(
                select(AutomationRule).where(
                    AutomationRule.tenant_id == tenant_id
                )
            )
        ).all()
    )
    known = {rule.trigger for rule in existing}
    for item in DEFAULT_RULES:
        trigger = item["trigger"]
        if not isinstance(trigger, AutomationTrigger):
            continue
        if trigger in known:
            continue
        rule = AutomationRule(
            id=uuid4(),
            tenant_id=tenant_id,
            trigger=trigger,
            name=str(item["name"]),
            delay_minutes=(
                item["delay_minutes"]
                if isinstance(item["delay_minutes"], int)
                else 0
            ),
            template=str(item["template"]),
            is_active=True,
        )
        session.add(rule)
        existing.append(rule)
    if len(existing) > len(known):
        try:
            await session.commit()
        except IntegrityError:
            await session.rollback()
        await set_tenant_context(session, tenant_id)
    return list(existing)


async def list_rules(
    session: AsyncSession,
    *,
    tenant_id: UUID,
) -> list[AutomationRule]:
    await ensure_default_rules(session, tenant_id=tenant_id)
    return list(
        (
            await session.scalars(
                select(AutomationRule)
                .where(AutomationRule.tenant_id == tenant_id)
                .order_by(AutomationRule.trigger)
            )
        ).all()
    )


async def get_rule(session: AsyncSession, rule_id: UUID) -> AutomationRule:
    rule = await session.get(AutomationRule, rule_id)
    if rule is None:
        raise AutomationNotFoundError
    return rule


async def update_rule(
    session: AsyncSession,
    *,
    rule: AutomationRule,
    changes: dict[str, object],
) -> AutomationRule:
    for field in ("name", "template", "is_active"):
        if field in changes and changes[field] is not None:
            setattr(rule, field, changes[field])
    await session.commit()
    await set_tenant_context(session, rule.tenant_id)
    return rule


async def _add_run(
    session: AsyncSession,
    *,
    tenant_id: UUID,
    rule: AutomationRule,
    client_id: UUID,
    appointment_id: UUID | None,
    scheduled_for: datetime,
    dedupe_key: str,
) -> None:
    exists = await session.scalar(
        select(AutomationRun.id).where(
            AutomationRun.tenant_id == tenant_id,
            AutomationRun.dedupe_key == dedupe_key,
        )
    )
    if exists is not None:
        return
    session.add(
        AutomationRun(
            id=uuid4(),
            tenant_id=tenant_id,
            rule_id=rule.id,
            client_id=client_id,
            appointment_id=appointment_id,
            status=AutomationRunStatus.PENDING,
            scheduled_for=scheduled_for,
            dedupe_key=dedupe_key,
        )
    )


async def schedule_appointment_automations(
    session: AsyncSession,
    *,
    appointment: Appointment,
) -> None:
    rules = await ensure_default_rules(
        session,
        tenant_id=appointment.tenant_id,
    )
    now = datetime.now(UTC)
    by_trigger = {
        rule.trigger: rule for rule in rules if rule.is_active
    }
    for trigger in (
        AutomationTrigger.BOOKING_CONFIRMATION,
        AutomationTrigger.REMINDER_24H,
        AutomationTrigger.REMINDER_2H,
        AutomationTrigger.CHECKIN_REMINDER,
    ):
        rule = by_trigger.get(trigger)
        if rule is None:
            continue
        if trigger == AutomationTrigger.BOOKING_CONFIRMATION:
            scheduled = now
        else:
            scheduled = appointment.starts_at + timedelta(
                minutes=rule.delay_minutes
            )
            if scheduled <= now:
                # Agendamento criado dentro da janela de check-in: envia assim
                # que o worker rodar, desde que o atendimento ainda não começou.
                if (
                    trigger == AutomationTrigger.CHECKIN_REMINDER
                    and appointment.starts_at > now
                ):
                    scheduled = now
                else:
                    continue
        await _add_run(
            session,
            tenant_id=appointment.tenant_id,
            rule=rule,
            client_id=appointment.client_id,
            appointment_id=appointment.id,
            scheduled_for=scheduled,
            dedupe_key=f"{trigger.value}:{appointment.id}",
        )
    await session.commit()
    await set_tenant_context(session, appointment.tenant_id)


async def schedule_post_service(
    session: AsyncSession,
    *,
    appointment: Appointment,
) -> None:
    rules = await ensure_default_rules(
        session,
        tenant_id=appointment.tenant_id,
    )
    rule = next(
        (
            item
            for item in rules
            if item.trigger == AutomationTrigger.POST_SERVICE
            and item.is_active
        ),
        None,
    )
    if rule is None:
        return
    scheduled = datetime.now(UTC) + timedelta(minutes=rule.delay_minutes)
    await _add_run(
        session,
        tenant_id=appointment.tenant_id,
        rule=rule,
        client_id=appointment.client_id,
        appointment_id=appointment.id,
        scheduled_for=scheduled,
        dedupe_key=f"{AutomationTrigger.POST_SERVICE.value}:{appointment.id}",
    )
    await session.commit()
    await set_tenant_context(session, appointment.tenant_id)


async def reschedule_appointment_automations(
    session: AsyncSession,
    *,
    appointment: Appointment,
) -> None:
    """Reprograma lembretes pendentes após reagendamento."""
    rules = await ensure_default_rules(
        session,
        tenant_id=appointment.tenant_id,
    )
    by_trigger = {
        rule.trigger: rule for rule in rules if rule.is_active
    }
    now = datetime.now(UTC)
    changed = False
    for trigger in (
        AutomationTrigger.REMINDER_24H,
        AutomationTrigger.REMINDER_2H,
        AutomationTrigger.CHECKIN_REMINDER,
    ):
        if (
            trigger == AutomationTrigger.CHECKIN_REMINDER
            and appointment.checked_in_at is not None
        ):
            continue
        rule = by_trigger.get(trigger)
        if rule is None:
            continue
        run = await session.scalar(
            select(AutomationRun)
            .where(
                AutomationRun.tenant_id == appointment.tenant_id,
                AutomationRun.appointment_id == appointment.id,
                AutomationRun.rule_id == rule.id,
            )
            .limit(1)
        )
        scheduled = appointment.starts_at + timedelta(
            minutes=rule.delay_minutes
        )
        if scheduled <= now:
            if run is not None and run.status == AutomationRunStatus.PENDING:
                run.status = AutomationRunStatus.SKIPPED
                run.error = "Reagendamento: lembrete já vencido"
                changed = True
            continue
        if run is None:
            await _add_run(
                session,
                tenant_id=appointment.tenant_id,
                rule=rule,
                client_id=appointment.client_id,
                appointment_id=appointment.id,
                scheduled_for=scheduled,
                dedupe_key=f"{trigger.value}:{appointment.id}",
            )
        else:
            run.status = AutomationRunStatus.PENDING
            run.scheduled_for = scheduled
            run.sent_at = None
            run.error = None
        changed = True
    if changed:
        await session.commit()
        await set_tenant_context(session, appointment.tenant_id)


async def skip_pending_for_appointment(
    session: AsyncSession,
    *,
    tenant_id: UUID,
    appointment_id: UUID,
) -> None:
    runs = (
        await session.scalars(
            select(AutomationRun).where(
                AutomationRun.appointment_id == appointment_id,
                AutomationRun.status == AutomationRunStatus.PENDING,
            )
        )
    ).all()
    for run in runs:
        run.status = AutomationRunStatus.SKIPPED
        run.error = "Agendamento cancelado/expirado"
    await session.commit()
    await set_tenant_context(session, tenant_id)


async def schedule_winback_runs(
    session: AsyncSession,
    *,
    tenant_id: UUID,
    today: date,
) -> int:
    rules = await ensure_default_rules(session, tenant_id=tenant_id)
    rule = next(
        (
            item
            for item in rules
            if item.trigger == AutomationTrigger.WINBACK_60D
            and item.is_active
        ),
        None,
    )
    if rule is None:
        return 0
    cutoff = datetime.now(UTC) - timedelta(days=60)
    last_appointment = (
        select(
            Appointment.client_id.label("client_id"),
            func.max(Appointment.starts_at).label("last_at"),
        )
        .where(Appointment.status == AppointmentStatus.COMPLETED)
        .group_by(Appointment.client_id)
        .subquery()
    )
    rows = (
        await session.execute(
            select(Client.id, last_appointment.c.last_at)
            .join(last_appointment, last_appointment.c.client_id == Client.id)
            .where(last_appointment.c.last_at < cutoff)
        )
    ).all()
    bucket = today.toordinal() // 60
    created = 0
    for client_id, _last_at in rows:
        key = f"{AutomationTrigger.WINBACK_60D.value}:{client_id}:{bucket}"
        exists = await session.scalar(
            select(AutomationRun.id).where(
                AutomationRun.tenant_id == tenant_id,
                AutomationRun.dedupe_key == key,
            )
        )
        if exists is not None:
            continue
        session.add(
            AutomationRun(
                id=uuid4(),
                tenant_id=tenant_id,
                rule_id=rule.id,
                client_id=client_id,
                appointment_id=None,
                status=AutomationRunStatus.PENDING,
                scheduled_for=datetime.now(UTC),
                dedupe_key=key,
            )
        )
        created += 1
    if created:
        await session.commit()
        await set_tenant_context(session, tenant_id)
    return created


def _render(
    template: str,
    *,
    client: Client,
    appointment: Appointment | None,
    tenant_slug: str | None = None,
) -> str:
    tz = ZoneInfo(settings.default_tenant_timezone)
    display_name = (
        appointment.client_name
        if appointment is not None and appointment.client_name
        else client.full_name
    )
    checkin_url = ""
    if appointment is not None and tenant_slug:
        base = settings.public_booking_base_url.rstrip("/")
        checkin_url = (
            f"{base}/checkin/{tenant_slug}/{appointment.checkin_token}"
        )
    values = {
        "client_name": display_name,
        "first_name": display_name.split(" ")[0],
        "phone": client.phone,
        "service": appointment.service.name if appointment else "atendimento",
        "collaborator": (
            appointment.collaborator.full_name if appointment else "equipe"
        ),
        "date": (
            appointment.starts_at.astimezone(tz).strftime("%d/%m/%Y")
            if appointment
            else ""
        ),
        "time": (
            appointment.starts_at.astimezone(tz).strftime("%H:%M")
            if appointment
            else ""
        ),
        "checkin_url": checkin_url,
        "checkin_link": checkin_url,
    }
    rendered = template
    for key, value in values.items():
        rendered = rendered.replace("{" + key + "}", str(value))
    return rendered


async def run_due(
    session: AsyncSession,
    *,
    tenant_id: UUID,
    now: datetime | None = None,
    limit: int = 50,
) -> dict[str, int]:
    moment = now or datetime.now(UTC)
    credentials = await get_credentials_for_tenant(session, tenant_id)
    tenant = await session.get(Tenant, tenant_id)
    tenant_slug = tenant.slug if tenant is not None else None
    runs = (
        await session.scalars(
            select(AutomationRun)
            .join(AutomationRule, AutomationRule.id == AutomationRun.rule_id)
            .where(
                AutomationRun.status == AutomationRunStatus.PENDING,
                AutomationRun.scheduled_for <= moment,
                AutomationRule.is_active.is_(True),
            )
            .order_by(AutomationRun.scheduled_for)
            .limit(limit)
            .with_for_update(skip_locked=True, of=AutomationRun)
        )
    ).all()
    sent = failed = skipped = 0
    for run in runs:
        rule = await session.get(AutomationRule, run.rule_id)
        client = await session.get(Client, run.client_id)
        if rule is None or client is None:
            run.status = AutomationRunStatus.SKIPPED
            run.error = "Régua ou cliente removido"
            skipped += 1
            continue
        if not client.whatsapp_opt_in or client.automation_paused:
            run.status = AutomationRunStatus.SKIPPED
            run.error = "Preferência de contato do cliente"
            skipped += 1
            continue
        if client.is_blocked:
            run.status = AutomationRunStatus.SKIPPED
            run.error = "Cliente bloqueado para atendimento"
            skipped += 1
            continue
        appointment = (
            await session.get(Appointment, run.appointment_id)
            if run.appointment_id is not None
            else None
        )
        is_checkin_rule = rule.trigger == AutomationTrigger.CHECKIN_REMINDER
        pre_service_triggers = (
            AutomationTrigger.BOOKING_CONFIRMATION,
            AutomationTrigger.REMINDER_24H,
            AutomationTrigger.REMINDER_2H,
            AutomationTrigger.CHECKIN_REMINDER,
        )
        if appointment is not None and appointment.status in (
            AppointmentStatus.CANCELLED,
            AppointmentStatus.EXPIRED,
            AppointmentStatus.NO_SHOW,
        ):
            run.status = AutomationRunStatus.SKIPPED
            run.error = "Agendamento sem atendimento"
            skipped += 1
            continue
        if (
            appointment is not None
            and rule.trigger in pre_service_triggers
            and appointment.starts_at <= moment
        ):
            run.status = AutomationRunStatus.SKIPPED
            run.error = "Horário do atendimento já passou"
            skipped += 1
            continue
        if is_checkin_rule:
            if appointment is None:
                run.status = AutomationRunStatus.SKIPPED
                run.error = "Agendamento ausente para check-in"
                skipped += 1
                continue
            if appointment.status == AppointmentStatus.COMPLETED:
                run.status = AutomationRunStatus.SKIPPED
                run.error = "Atendimento já concluído"
                skipped += 1
                continue
            if appointment.status not in (
                AppointmentStatus.SCHEDULED,
                AppointmentStatus.CONFIRMED,
            ):
                run.status = AutomationRunStatus.SKIPPED
                run.error = "Agendamento sem confirmação para check-in"
                skipped += 1
                continue
            if appointment.checked_in_at is not None:
                run.status = AutomationRunStatus.SKIPPED
                run.error = "Check-in já realizado"
                skipped += 1
                continue
        text = _render(
            rule.template,
            client=client,
            appointment=appointment,
            tenant_slug=tenant_slug,
        )
        if await send_whatsapp_message(
            phone=client.phone,
            text=text,
            credentials=credentials,
        ):
            run.status = AutomationRunStatus.SENT
            run.sent_at = moment
            sent += 1
        else:
            run.status = AutomationRunStatus.FAILED
            run.error = "Falha no envio WhatsApp"
            failed += 1
    await session.commit()
    await set_tenant_context(session, tenant_id)
    return {"processed": len(runs), "sent": sent, "failed": failed, "skipped": skipped}


async def list_runs(
    session: AsyncSession,
    *,
    limit: int = 100,
) -> list[AutomationRun]:
    return list(
        (
            await session.scalars(
                select(AutomationRun)
                .order_by(AutomationRun.created_at.desc())
                .limit(limit)
            )
        ).all()
    )

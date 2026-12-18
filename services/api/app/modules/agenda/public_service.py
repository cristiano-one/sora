"""Link mágico e agendamento público (sem login)."""

import re
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from app.api.schemas.agenda import AvailabilityResponse
from app.api.schemas.payments import PublicPaymentConfirmResponse
from app.api.schemas.public_booking import (
    MagicLinkResponse,
    PublicAppointmentResponse,
    PublicClientBenefitsResponse,
    PublicContextResponse,
    PublicCreditResponse,
    PublicProfessionalResponse,
    PublicSelfAppointmentResponse,
    PublicServiceResponse,
)
from app.api.schemas.subscriptions import PublicSubscriptionResponse
from app.core.audit import record_audit
from app.core.config import settings
from app.core.locks import acquire_lock, release_lock
from app.core.redis import tenant_key
from app.db.rls import set_tenant_context
from app.models import (
    Appointment,
    AppointmentStatus,
    Client,
    ClientSubscription,
    ClientSubscriptionStatus,
    PaymentStatus,
    Service,
    SubscriptionPlan,
    Tenant,
    User,
    UserRole,
)
from app.modules.agenda.service import (
    LOCK_TTL_SECONDS,
    AgendaBusyError,
    SlotUnavailableError,
    _as_utc,
    _compute_slots,
    _insert_appointment,
    _is_overlap_conflict,
    _lock_key,
    _total_minutes,
    eligible_collaborators,
    expire_pending_deposits,
    professional_is_free,
    resolve_deposit_amount,
    resolve_quota_subscription,
)
from app.modules.automations.service import (
    reschedule_appointment_automations,
    skip_pending_for_appointment,
)
from app.modules.credits.service import list_credits, remaining_amount
from app.modules.payments.service import (
    cancel_pending_payments,
    confirm_payment,
    create_payment_intent,
    expire_payment,
    get_payment,
    get_payment_for_appointment,
    get_payment_for_subscription,
    payment_response,
)
from app.modules.subscriptions.service import (
    SubscriptionConflictError,
    SubscriptionNotFoundError,
    create_client_subscription,
    get_active_subscription,
    get_latest_subscription,
    public_plan_response,
    public_subscription_response,
    release_quota,
)
from app.modules.tenants.settings import (
    DEFAULT_THEME_COLOR,
    get_tenant_settings,
)
from redis.asyncio import Redis
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

MAGIC_TOKEN_TTL_SECONDS = 20 * 60
PUBLIC_GENERIC_BLOCKED_MESSAGE = (
    "Não foi possível concluir a solicitação. Fale com a recepção."
)
SELF_ACTIVE_STATUSES = (
    AppointmentStatus.SCHEDULED,
    AppointmentStatus.PENDING_DEPOSIT,
    AppointmentStatus.CONFIRMED,
)
SELF_RESCHEDULABLE_STATUSES = (
    AppointmentStatus.SCHEDULED,
    AppointmentStatus.CONFIRMED,
)
SELF_CANCELLABLE_STATUSES = SELF_ACTIVE_STATUSES


class InvalidMagicLinkError(Exception):
    """Token ausente, inválido ou expirado."""


class PublicTenantNotFoundError(Exception):
    """Slug de clínica inexistente/inativo."""


class PublicBookingError(Exception):
    """Dados inválidos no fluxo público."""


class PublicBookingConflictError(Exception):
    """Conflito genérico (inclui cliente bloqueado, sem revelar o motivo)."""


class PaymentNotFoundError(Exception):
    """Pagamento inexistente ou de outro cliente."""


class PublicAppointmentNotFoundError(Exception):
    """Agendamento inexistente ou de outro cliente/tenant."""


def normalize_phone(value: str) -> str:
    digits = re.sub(r"\D", "", value)
    if len(digits) < 10:
        raise PublicBookingError("Telefone inválido")
    return digits


async def _tenant_id_by_slug(session: AsyncSession, slug: str) -> UUID | None:
    value = await session.scalar(
        text("SELECT public.resolve_tenant_id_by_slug(:slug)"),
        {"slug": slug.strip().lower()},
    )
    if value is None:
        return None
    return UUID(str(value))


async def _client_by_phone(session: AsyncSession, phone: str) -> Client | None:
    digits = normalize_phone(phone)
    return await session.scalar(
        select(Client)
        .where(func.regexp_replace(Client.phone, "[^0-9]", "", "g") == digits)
        .limit(1)
    )


async def create_magic_link(
    session: AsyncSession,
    redis: Redis,
    *,
    slug: str,
    phone: str,
) -> MagicLinkResponse:
    """Gera token no Redis (TTL 20 min) e devolve o link leve."""
    tenant_id = await _tenant_id_by_slug(session, slug)
    if tenant_id is None:
        raise PublicTenantNotFoundError

    digits = normalize_phone(phone)
    token = uuid4().hex
    await redis.set(
        tenant_key(tenant_id, "public", "magic", token),
        digits,
        ex=MAGIC_TOKEN_TTL_SECONDS,
    )
    base = settings.public_booking_base_url.rstrip("/")
    return MagicLinkResponse(
        url=f"{base}/public/{slug}?t={token}",
        expires_in=MAGIC_TOKEN_TTL_SECONDS,
    )


async def _validate_magic(
    session: AsyncSession,
    redis: Redis,
    *,
    slug: str,
    token: str,
) -> tuple[UUID, str]:
    tenant_id = await _tenant_id_by_slug(session, slug)
    if tenant_id is None:
        raise PublicTenantNotFoundError

    phone = await redis.get(tenant_key(tenant_id, "public", "magic", token))
    if phone is None:
        raise InvalidMagicLinkError

    await set_tenant_context(session, tenant_id)
    return tenant_id, str(phone)


async def _eligible_professionals(session: AsyncSession) -> list[User]:
    """Colaboradores ativos aptos ao agendamento público.

    A regra é centralizada em `eligible_collaborators` para que contexto,
    disponibilidade e criação usem exatamente a mesma lista. Quando existir
    vínculo serviço ↔ profissional, o filtro deve entrar nessa função.
    """
    return await eligible_collaborators(session)


async def _professional_is_free(
    session: AsyncSession,
    *,
    collaborator_id: UUID,
    start: datetime,
    end: datetime,
) -> bool:
    """Verifica sobreposição para um profissional (sem criar nada)."""
    return await professional_is_free(
        session,
        collaborator_id=collaborator_id,
        start=start,
        end=end,
    )


async def get_public_context(
    session: AsyncSession,
    redis: Redis,
    *,
    slug: str,
    token: str,
) -> PublicContextResponse:
    """Retorna apenas dados públicos da clínica e o nome do próprio cliente."""
    tenant_id, phone = await _validate_magic(
        session,
        redis,
        slug=slug,
        token=token,
    )
    tenant = await session.get(Tenant, tenant_id)
    if tenant is None:
        raise PublicTenantNotFoundError
    tenant_settings = await get_tenant_settings(session, tenant_id)

    services = (
        await session.scalars(
            select(Service).where(Service.is_active).order_by(Service.name)
        )
    ).all()
    professionals = await _eligible_professionals(session)
    client = await _client_by_phone(session, phone)
    plans = (
        await session.scalars(
            select(SubscriptionPlan)
            .where(SubscriptionPlan.is_active)
            .order_by(SubscriptionPlan.name)
        )
    ).all()
    active_subscription = (
        await get_active_subscription(session, client_id=client.id)
        if client is not None
        else None
    )

    return PublicContextResponse(
        tenant_name=tenant.name,
        tenant_slug=tenant.slug,
        client_name=client.full_name if client is not None else None,
        theme_primary_color=(
            tenant_settings.theme_primary_color
            if tenant_settings is not None
            else DEFAULT_THEME_COLOR
        ),
        locale=(
            tenant_settings.locale if tenant_settings is not None else "pt-BR"
        ),
        services=[
            PublicServiceResponse(
                id=service.id,
                name=service.name,
                duration_minutes=service.duration_minutes,
                price=service.price if service.show_average_price else None,
            )
            for service in services
        ],
        professionals=[
            PublicProfessionalResponse(id=user.id, full_name=user.full_name)
            for user in professionals
        ],
        plans=[public_plan_response(plan) for plan in plans],
        subscription=(
            await public_subscription_response(session, active_subscription)
            if active_subscription is not None
            else None
        ),
    )


async def _public_service(
    session: AsyncSession,
    service_id: UUID,
) -> Service:
    service = await session.get(Service, service_id)
    if service is None or not service.is_active:
        raise PublicBookingError("Serviço inválido")
    return service


async def _public_professional(
    session: AsyncSession,
    collaborator_id: UUID,
) -> User:
    professional = await session.get(User, collaborator_id)
    if (
        professional is None
        or not professional.is_active
        or professional.role != UserRole.COLLABORATOR
    ):
        raise PublicBookingError("Profissional inválido")
    return professional


async def public_availability(
    session: AsyncSession,
    redis: Redis,
    *,
    slug: str,
    token: str,
    service_id: UUID,
    collaborator_id: UUID | None,
    day: date,
) -> AvailabilityResponse:
    """Disponibilidade pública; cliente bloqueado recebe lista vazia (neutro).

    Quando `collaborator_id` é nulo, retorna a união dos horários livres de todos
    os colaboradores elegíveis ("qualquer profissional").
    """
    _, phone = await _validate_magic(
        session,
        redis,
        slug=slug,
        token=token,
    )
    service = await _public_service(session, service_id)
    client = await _client_by_phone(session, phone)

    professionals = (
        [await _public_professional(session, collaborator_id)]
        if collaborator_id is not None
        else await _eligible_professionals(session)
    )
    response_collaborator_id = (
        professionals[0].id if collaborator_id is not None and professionals else None
    )

    if client is not None and client.is_blocked:
        return AvailabilityResponse(
            collaborator_id=response_collaborator_id,
            service_id=service.id,
            date=day,
            duration_minutes=service.duration_minutes,
            buffer_minutes=service.buffer_minutes,
            available=False,
            available_slots=[],
        )

    all_slots: set[str] = set()
    for professional in professionals:
        result = await _compute_slots(
            session,
            collaborator=professional,
            service=service,
            day=day,
        )
        all_slots.update(result.available_slots)

    return AvailabilityResponse(
        collaborator_id=response_collaborator_id,
        service_id=service.id,
        date=day,
        duration_minutes=service.duration_minutes,
        buffer_minutes=service.buffer_minutes,
        available=bool(all_slots),
        available_slots=sorted(all_slots),
    )


async def public_create_appointment(
    session: AsyncSession,
    redis: Redis,
    *,
    slug: str,
    token: str,
    service_id: UUID,
    collaborator_id: UUID | None,
    starts_at: datetime,
    full_name: str,
) -> PublicAppointmentResponse:
    """Cria o agendamento público usando as mesmas travas do fluxo interno.

    Com `collaborator_id` nulo ("qualquer profissional"), escolhe um colaborador
    elegível que esteja livre no horário. A decisão usa o mesmo conjunto de
    elegíveis do contexto/disponibilidade e a gravação continua protegida pelo
    lock Redis + constraint EXCLUDE do PostgreSQL (nenhum double booking).
    """
    tenant_id, phone = await _validate_magic(
        session,
        redis,
        slug=slug,
        token=token,
    )
    await expire_pending_deposits(session, tenant_id=tenant_id)
    service = await _public_service(session, service_id)

    start = _as_utc(starts_at)
    if start <= datetime.now(UTC):
        raise PublicBookingError("Horário inválido")
    tz = ZoneInfo(settings.default_tenant_timezone)
    local_start = start.astimezone(tz)
    if local_start.second != 0 or local_start.microsecond != 0:
        raise PublicBookingError("Horário inválido")
    slot_label = local_start.strftime("%H:%M")
    end = start + timedelta(minutes=_total_minutes(service))

    if collaborator_id is None:
        free_professionals: list[User] = []
        for candidate in await _eligible_professionals(session):
            availability = await _compute_slots(
                session,
                collaborator=candidate,
                service=service,
                day=local_start.date(),
            )
            if slot_label not in availability.available_slots:
                continue
            if await _professional_is_free(
                session,
                collaborator_id=candidate.id,
                start=start,
                end=end,
            ):
                free_professionals.append(candidate)
        if not free_professionals:
            raise PublicBookingConflictError("Horário indisponível")
        # Em caso de corrida entre dois clientes, o lock Redis e a constraint
        # EXCLUDE do PostgreSQL garantem que apenas um agendamento seja criado;
        # o perdedor recebe 409 e escolhe outro horário. Nunca há sobreposição.
        professional = free_professionals[0]
    else:
        professional = await _public_professional(session, collaborator_id)
        availability = await _compute_slots(
            session,
            collaborator=professional,
            service=service,
            day=local_start.date(),
        )
        if slot_label not in availability.available_slots:
            raise PublicBookingConflictError("Horário indisponível")

    name = full_name.strip()
    if len(name) < 2:
        raise PublicBookingError("Informe seu nome")

    client = await _client_by_phone(session, phone)
    if client is not None and client.is_blocked:
        raise PublicBookingConflictError(
            "Não foi possível concluir o agendamento. Fale com a recepção."
        )

    existing_client_name = client.full_name if client is not None else None
    if client is None:
        client = Client(
            tenant_id=tenant_id,
            full_name=name,
            phone=phone,
            score=100,
            is_blocked=False,
        )
        session.add(client)
        await session.flush()
    appointment_client_name = (
        name
        if existing_client_name is not None and name != existing_client_name
        else None
    )

    subscription = await resolve_quota_subscription(
        session,
        client=client,
        service=service,
        start=start,
    )
    deposit_amount = (
        None
        if subscription is not None
        else await resolve_deposit_amount(
            session,
            tenant_id=tenant_id,
            client=client,
            service=service,
        )
    )

    appointment = await _insert_appointment(
        session,
        redis,
        tenant_id=tenant_id,
        collaborator=professional,
        client=client,
        service=service,
        start=start,
        notes=None,
        created_by=None,
        deposit_amount=deposit_amount,
        subscription=subscription,
        client_name=appointment_client_name,
    )
    payment = await get_payment_for_appointment(session, appointment.id)
    return PublicAppointmentResponse(
        id=appointment.id,
        starts_at=appointment.starts_at,
        ends_at=appointment.ends_at,
        status=appointment.status,
        service_name=service.name,
        collaborator_name=professional.full_name,
        deposit_amount=appointment.deposit_amount,
        used_subscription=appointment.subscription_id is not None,
        payment=payment_response(payment) if payment is not None else None,
    )


async def public_create_subscription(
    session: AsyncSession,
    redis: Redis,
    *,
    slug: str,
    token: str,
    plan_id: UUID,
    full_name: str | None,
) -> PublicSubscriptionResponse:
    """Contrata um plano pelo link mágico (cliente existente ou novo)."""
    tenant_id, phone = await _validate_magic(
        session,
        redis,
        slug=slug,
        token=token,
    )
    client = await _client_by_phone(session, phone)
    if client is not None and client.is_blocked:
        raise PublicBookingConflictError(
            "Não foi possível concluir a contratação. Fale com a recepção."
        )

    if client is None:
        name = (full_name or "").strip()
        if len(name) < 2:
            raise PublicBookingError("Informe seu nome")
        client = Client(
            tenant_id=tenant_id,
            full_name=name,
            phone=phone,
            score=100,
            is_blocked=False,
        )
        session.add(client)
        await session.flush()

    now = datetime.now(UTC)
    latest = await get_latest_subscription(session, client_id=client.id)
    if latest is not None:
        if latest.status == ClientSubscriptionStatus.ACTIVE:
            raise PublicBookingConflictError("Você já possui uma assinatura ativa.")
        pending = await get_payment_for_subscription(session, latest.id)
        if (
            pending is not None
            and pending.status == PaymentStatus.PENDING
            and pending.expires_at > now
        ):
            raise PublicBookingConflictError(
                "Você já possui uma assinatura aguardando pagamento."
            )
        if pending is not None and pending.status == PaymentStatus.PENDING:
            pending.status = PaymentStatus.EXPIRED
        latest.status = ClientSubscriptionStatus.EXPIRED
        await session.flush()

    try:
        subscription = await create_client_subscription(
            session,
            tenant_id=tenant_id,
            client=client,
            plan_id=plan_id,
            status=ClientSubscriptionStatus.PENDING_PAYMENT,
            now=now,
            commit=False,
        )
    except SubscriptionConflictError as exc:
        raise PublicBookingConflictError(
            "Você já possui uma assinatura ativa."
        ) from exc
    except SubscriptionNotFoundError as exc:
        raise PublicBookingError("Plano inválido") from exc

    if subscription.plan.price <= 0:
        subscription.status = ClientSubscriptionStatus.ACTIVE
        await session.commit()
        await set_tenant_context(session, tenant_id)
        return await public_subscription_response(session, subscription)

    payment = await create_payment_intent(
        session,
        tenant_id=tenant_id,
        client_id=client.id,
        amount=subscription.plan.price,
        expires_at=now
        + timedelta(minutes=settings.payment_subscription_ttl_minutes),
        subscription_id=subscription.id,
    )
    await session.commit()
    await set_tenant_context(session, tenant_id)
    return await public_subscription_response(
        session,
        subscription,
        payment_response(payment),
    )


async def public_get_payment(
    session: AsyncSession,
    redis: Redis,
    *,
    slug: str,
    token: str,
    payment_id: UUID,
) -> PublicPaymentConfirmResponse:
    """Consulta o status do próprio pagamento (polling do link)."""
    tenant_id, phone = await _validate_magic(
        session,
        redis,
        slug=slug,
        token=token,
    )
    client = await _client_by_phone(session, phone)
    payment = await get_payment(session, payment_id)
    if client is None or payment is None or payment.client_id != client.id:
        raise PaymentNotFoundError

    if (
        payment.status == PaymentStatus.PENDING
        and payment.expires_at <= datetime.now(UTC)
    ):
        await expire_payment(session, payment)
        await session.commit()
        await set_tenant_context(session, tenant_id)

    data = payment_response(payment)
    return PublicPaymentConfirmResponse(**data.model_dump())


async def public_confirm_mock_payment(
    session: AsyncSession,
    redis: Redis,
    *,
    slug: str,
    token: str,
    payment_id: UUID,
) -> PublicPaymentConfirmResponse:
    """Confirma o Pix no provider mock, com checagem de dono e expiração."""
    if settings.payment_provider != "mock":
        raise PaymentNotFoundError

    tenant_id, phone = await _validate_magic(
        session,
        redis,
        slug=slug,
        token=token,
    )
    client = await _client_by_phone(session, phone)
    payment = await get_payment(session, payment_id)
    if client is None or payment is None or payment.client_id != client.id:
        raise PaymentNotFoundError

    if payment.status == PaymentStatus.PAID:
        appointment = (
            await session.get(Appointment, payment.appointment_id)
            if payment.appointment_id is not None
            else None
        )
        subscription = (
            await session.get(ClientSubscription, payment.subscription_id)
            if payment.subscription_id is not None
            else None
        )
        data = payment_response(payment)
        return PublicPaymentConfirmResponse(
            **data.model_dump(),
            appointment_status=(
                appointment.status if appointment is not None else None
            ),
            subscription_status=(
                subscription.status if subscription is not None else None
            ),
        )

    if payment.status != PaymentStatus.PENDING:
        raise PublicBookingConflictError("Pagamento indisponível")

    now = datetime.now(UTC)
    if payment.expires_at <= now:
        await expire_payment(session, payment)
        await session.commit()
        await set_tenant_context(session, tenant_id)
        raise PublicBookingConflictError("Pagamento expirado")

    if payment.appointment_id is not None:
        appointment = await session.get(Appointment, payment.appointment_id)
        if appointment is None or appointment.status not in (
            AppointmentStatus.PENDING_DEPOSIT,
            AppointmentStatus.CONFIRMED,
        ):
            raise PublicBookingConflictError("Pagamento indisponível")

    appointment, subscription = await confirm_payment(
        session,
        payment,
        now=now,
    )
    await session.commit()
    await set_tenant_context(session, tenant_id)
    data = payment_response(payment)
    return PublicPaymentConfirmResponse(
        **data.model_dump(),
        appointment_status=(
            appointment.status if appointment is not None else None
        ),
        subscription_status=(
            subscription.status if subscription is not None else None
        ),
    )


async def _load_self_client(
    session: AsyncSession,
    redis: Redis,
    *,
    slug: str,
    token: str,
) -> tuple[UUID, Client]:
    """Valida o link mágico e garante cliente existente e não bloqueado."""
    tenant_id, phone = await _validate_magic(
        session,
        redis,
        slug=slug,
        token=token,
    )
    client = await _client_by_phone(session, phone)
    if client is None:
        raise PublicAppointmentNotFoundError
    if client.is_blocked:
        raise PublicBookingConflictError(PUBLIC_GENERIC_BLOCKED_MESSAGE)
    return tenant_id, client


async def _own_appointment(
    session: AsyncSession,
    *,
    client: Client,
    appointment_id: UUID,
) -> Appointment:
    appointment = await session.get(Appointment, appointment_id)
    if appointment is None or appointment.client_id != client.id:
        raise PublicAppointmentNotFoundError
    return appointment


def _self_appointment_response(
    *,
    slug: str,
    appointment: Appointment,
) -> PublicSelfAppointmentResponse:
    checkin_url: str | None = None
    if (
        appointment.status in SELF_ACTIVE_STATUSES
        and appointment.checked_in_at is None
    ):
        base = settings.public_booking_base_url.rstrip("/")
        checkin_url = (
            f"{base}/checkin/{slug}/{appointment.checkin_token}"
        )
    return PublicSelfAppointmentResponse(
        id=appointment.id,
        service_id=appointment.service_id,
        service_name=appointment.service.name,
        collaborator_id=appointment.collaborator_id,
        collaborator_name=appointment.collaborator.full_name,
        starts_at=appointment.starts_at,
        ends_at=appointment.ends_at,
        status=appointment.status,
        deposit_amount=appointment.deposit_amount,
        used_subscription=appointment.subscription_id is not None,
        checked_in_at=appointment.checked_in_at,
        checkin_url=checkin_url,
    )


async def public_list_self_appointments(
    session: AsyncSession,
    redis: Redis,
    *,
    slug: str,
    token: str,
) -> list[PublicSelfAppointmentResponse]:
    """Lista apenas os agendamentos do próprio telefone (futuros + histórico)."""
    tenant_id, phone = await _validate_magic(
        session,
        redis,
        slug=slug,
        token=token,
    )
    client = await _client_by_phone(session, phone)
    if client is None or client.is_blocked:
        return []
    await expire_pending_deposits(session, tenant_id=tenant_id)
    appointments = list(
        (
            await session.scalars(
                select(Appointment)
                .where(Appointment.client_id == client.id)
                .order_by(Appointment.starts_at.desc())
                .limit(100)
            )
        ).all()
    )
    now = datetime.now(UTC)
    upcoming = sorted(
        (
            item
            for item in appointments
            if item.status in SELF_ACTIVE_STATUSES and item.ends_at >= now
        ),
        key=lambda item: item.starts_at,
    )
    upcoming_ids = {item.id for item in upcoming}
    history = sorted(
        (item for item in appointments if item.id not in upcoming_ids),
        key=lambda item: item.starts_at,
        reverse=True,
    )[:5]
    return [
        _self_appointment_response(slug=slug, appointment=item)
        for item in [*upcoming, *history]
    ]


async def public_confirm_self_appointment(
    session: AsyncSession,
    redis: Redis,
    *,
    slug: str,
    token: str,
    appointment_id: UUID,
    ip_address: str | None = None,
) -> PublicSelfAppointmentResponse:
    """Confirma o próprio agendamento sem expor regras internas."""
    tenant_id, client = await _load_self_client(
        session,
        redis,
        slug=slug,
        token=token,
    )
    await expire_pending_deposits(session, tenant_id=tenant_id)
    appointment = await _own_appointment(
        session,
        client=client,
        appointment_id=appointment_id,
    )
    if appointment.starts_at <= datetime.now(UTC):
        raise PublicBookingConflictError(
            "Não foi possível confirmar este agendamento."
        )
    if appointment.status == AppointmentStatus.CONFIRMED:
        return _self_appointment_response(slug=slug, appointment=appointment)
    if appointment.status == AppointmentStatus.PENDING_DEPOSIT:
        raise PublicBookingConflictError(
            "Pague o sinal para confirmar este agendamento."
        )
    if appointment.status != AppointmentStatus.SCHEDULED:
        raise PublicBookingConflictError(
            "Não foi possível confirmar este agendamento."
        )

    appointment.status = AppointmentStatus.CONFIRMED
    await session.commit()
    await set_tenant_context(session, tenant_id)
    await record_audit(
        session,
        tenant_id=tenant_id,
        actor=None,
        action="public.appointment.confirm",
        resource_type="appointment",
        resource_id=appointment.id,
        ip_address=ip_address,
        details={"channel": "magic_link"},
        actor_role="PUBLIC",
    )
    return _self_appointment_response(slug=slug, appointment=appointment)


async def public_cancel_self_appointment(
    session: AsyncSession,
    redis: Redis,
    *,
    slug: str,
    token: str,
    appointment_id: UUID,
    ip_address: str | None = None,
) -> PublicSelfAppointmentResponse:
    """Cancela o próprio agendamento liberando horário, cota e automações."""
    tenant_id, client = await _load_self_client(
        session,
        redis,
        slug=slug,
        token=token,
    )
    await expire_pending_deposits(session, tenant_id=tenant_id)
    appointment = await _own_appointment(
        session,
        client=client,
        appointment_id=appointment_id,
    )
    if appointment.starts_at <= datetime.now(UTC):
        raise PublicBookingConflictError(
            "Não foi possível cancelar este agendamento."
        )
    if appointment.status == AppointmentStatus.CANCELLED:
        return _self_appointment_response(slug=slug, appointment=appointment)
    if appointment.status not in SELF_CANCELLABLE_STATUSES:
        raise PublicBookingConflictError(
            "Não foi possível cancelar este agendamento."
        )

    appointment.status = AppointmentStatus.CANCELLED
    await release_quota(session, appointment_id=appointment.id)
    await cancel_pending_payments(session, appointment_id=appointment.id)
    await session.commit()
    await set_tenant_context(session, tenant_id)
    await skip_pending_for_appointment(
        session,
        tenant_id=tenant_id,
        appointment_id=appointment.id,
    )
    await record_audit(
        session,
        tenant_id=tenant_id,
        actor=None,
        action="public.appointment.cancel",
        resource_type="appointment",
        resource_id=appointment.id,
        ip_address=ip_address,
        details={"channel": "magic_link"},
        actor_role="PUBLIC",
    )
    return _self_appointment_response(slug=slug, appointment=appointment)


async def public_reschedule_self_appointment(
    session: AsyncSession,
    redis: Redis,
    *,
    slug: str,
    token: str,
    appointment_id: UUID,
    starts_at: datetime,
    ip_address: str | None = None,
) -> PublicSelfAppointmentResponse:
    """Reagenda o próprio agendamento com Redis lock + EXCLUDE gist."""
    tenant_id, client = await _load_self_client(
        session,
        redis,
        slug=slug,
        token=token,
    )
    await expire_pending_deposits(session, tenant_id=tenant_id)
    appointment = await _own_appointment(
        session,
        client=client,
        appointment_id=appointment_id,
    )
    if appointment.status not in SELF_RESCHEDULABLE_STATUSES:
        raise PublicBookingConflictError(
            "Não foi possível reagendar este agendamento."
        )

    start = _as_utc(starts_at)
    if start <= datetime.now(UTC):
        raise PublicBookingError("Horário inválido")
    if start == appointment.starts_at:
        return _self_appointment_response(slug=slug, appointment=appointment)

    service = await session.get(Service, appointment.service_id)
    collaborator = await session.get(User, appointment.collaborator_id)
    if service is None or collaborator is None:
        raise PublicBookingConflictError(
            "Não foi possível reagendar este agendamento."
        )
    ends_at = start + timedelta(minutes=_total_minutes(service))
    lock_key = _lock_key(
        tenant_id=tenant_id,
        collaborator_id=appointment.collaborator_id,
        starts_at=start,
    )
    lock_token = await acquire_lock(
        redis,
        lock_key,
        ttl_seconds=LOCK_TTL_SECONDS,
    )
    if lock_token is None:
        raise AgendaBusyError
    try:
        tz = ZoneInfo(settings.default_tenant_timezone)
        local_start = start.astimezone(tz)
        availability = await _compute_slots(
            session,
            collaborator=collaborator,
            service=service,
            day=local_start.date(),
            exclude_appointment_id=appointment.id,
        )
        if (
            local_start.second != 0
            or local_start.microsecond != 0
            or local_start.strftime("%H:%M") not in availability.available_slots
        ):
            raise PublicBookingConflictError(
                "Horário indisponível. Escolha outro horário."
            )
        free = await professional_is_free(
            session,
            collaborator_id=appointment.collaborator_id,
            start=start,
            end=ends_at,
            exclude_appointment_id=appointment.id,
        )
        if not free:
            raise PublicBookingConflictError(
                "Horário indisponível. Escolha outro horário."
            )
        appointment.starts_at = start
        appointment.ends_at = ends_at
        try:
            await session.commit()
        except IntegrityError as exc:
            await session.rollback()
            if _is_overlap_conflict(exc):
                raise SlotUnavailableError from exc
            raise
        await set_tenant_context(session, tenant_id)
        await reschedule_appointment_automations(
            session,
            appointment=appointment,
        )
        await record_audit(
            session,
            tenant_id=tenant_id,
            actor=None,
            action="public.appointment.reschedule",
            resource_type="appointment",
            resource_id=appointment.id,
            ip_address=ip_address,
            details={"channel": "magic_link"},
            actor_role="PUBLIC",
        )
    finally:
        await release_lock(redis, lock_key, lock_token)
    return _self_appointment_response(slug=slug, appointment=appointment)


async def public_client_benefits(
    session: AsyncSession,
    redis: Redis,
    *,
    slug: str,
    token: str,
) -> PublicClientBenefitsResponse:
    """Consulta apenas cotas/créditos ativos do próprio cliente."""
    _, phone = await _validate_magic(
        session,
        redis,
        slug=slug,
        token=token,
    )
    client = await _client_by_phone(session, phone)
    if client is None or client.is_blocked:
        return PublicClientBenefitsResponse(subscription=None, credits=[])

    active_subscription = await get_active_subscription(
        session,
        client_id=client.id,
    )
    today = datetime.now(
        ZoneInfo(settings.default_tenant_timezone)
    ).date()
    credits: list[PublicCreditResponse] = []
    for credit in await list_credits(session, client_id=client.id):
        remaining = remaining_amount(credit)
        if remaining <= Decimal("0") or credit.expires_at < today:
            continue
        credits.append(
            PublicCreditResponse(
                amount=credit.amount,
                used_amount=credit.used_amount,
                remaining_amount=remaining,
                reason=credit.reason,
                reference=credit.reference,
                expires_at=credit.expires_at,
                is_available=True,
            )
        )
    return PublicClientBenefitsResponse(
        subscription=(
            await public_subscription_response(session, active_subscription)
            if active_subscription is not None
            else None
        ),
        credits=credits,
    )

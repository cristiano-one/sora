"""Endpoints públicos de link mágico e agendamento (sem login)."""

from datetime import UTC, date, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from redis.asyncio import Redis
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.schemas.agenda import AvailabilityResponse
from app.api.schemas.payments import PublicPaymentConfirmResponse
from app.api.schemas.public_booking import (
    MagicLinkRequest,
    MagicLinkResponse,
    PublicAppointmentCreateRequest,
    PublicAppointmentResponse,
    PublicCheckinResponse,
    PublicClientBenefitsResponse,
    PublicContextResponse,
    PublicRescheduleRequest,
    PublicSelfAppointmentResponse,
)
from app.api.schemas.subscriptions import (
    PublicSubscriptionCreateRequest,
    PublicSubscriptionResponse,
)
from app.core.audit import client_ip
from app.core.internal_auth import verify_internal_token
from app.core.redis import get_redis
from app.db.rls import set_tenant_context
from app.db.session import get_session
from app.models import Appointment, AppointmentStatus, Tenant
from app.modules.agenda.public_service import (
    InvalidMagicLinkError,
    PaymentNotFoundError,
    PublicAppointmentNotFoundError,
    PublicBookingConflictError,
    PublicBookingError,
    PublicTenantNotFoundError,
    create_magic_link,
    get_public_context,
    public_availability,
    public_cancel_self_appointment,
    public_client_benefits,
    public_confirm_mock_payment,
    public_confirm_self_appointment,
    public_create_appointment,
    public_create_subscription,
    public_get_payment,
    public_list_self_appointments,
    public_reschedule_self_appointment,
)
from app.modules.agenda.service import (
    AgendaBusyError,
    InvalidAppointmentError,
    QuotaUnavailableError,
    SlotUnavailableError,
)

router = APIRouter(prefix="/public", tags=["public-booking"])


def _map_public_error(exc: Exception) -> HTTPException:
    if isinstance(exc, InvalidMagicLinkError):
        return HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Link inválido ou expirado",
        )
    if isinstance(exc, PublicTenantNotFoundError):
        return HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Clínica não encontrada",
        )
    if isinstance(exc, PaymentNotFoundError):
        return HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Pagamento não encontrado",
        )
    if isinstance(exc, PublicAppointmentNotFoundError):
        return HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Agendamento não encontrado",
        )
    if isinstance(exc, PublicBookingConflictError):
        return HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        )
    if isinstance(exc, (AgendaBusyError, SlotUnavailableError)):
        return HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Horário indisponível",
        )
    if isinstance(exc, QuotaUnavailableError):
        return HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cota do plano indisponível",
        )
    if isinstance(exc, (PublicBookingError, InvalidAppointmentError)):
        return HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        )
    return HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        detail="Não foi possível concluir o agendamento",
    )


_CHECKIN_BLOCKED_STATUSES = (
    AppointmentStatus.CANCELLED,
    AppointmentStatus.EXPIRED,
    AppointmentStatus.COMPLETED,
    AppointmentStatus.NO_SHOW,
)


async def _checkin_response(
    session: AsyncSession,
    *,
    slug: str,
    token: str,
    mark: bool,
) -> PublicCheckinResponse:
    tenant_id = await session.scalar(
        text("SELECT public.resolve_tenant_id_by_slug(:slug)"),
        {"slug": slug.strip().lower()},
    )
    if tenant_id is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Check-in não encontrado",
        )
    await set_tenant_context(session, UUID(str(tenant_id)))
    tenant = await session.get(Tenant, UUID(str(tenant_id)))
    appointment = await session.scalar(
        select(Appointment).where(Appointment.checkin_token == token)
    )
    if appointment is None or tenant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Check-in não encontrado",
        )
    blocked = appointment.status in _CHECKIN_BLOCKED_STATUSES
    if mark and not blocked and appointment.checked_in_at is None:
        appointment.checked_in_at = datetime.now(UTC)
        await session.commit()
        await set_tenant_context(session, UUID(str(tenant_id)))
    return PublicCheckinResponse(
        tenant_name=tenant.name,
        client_name=(
            appointment.client_name or appointment.client.full_name
        ).split(" ")[0],
        service_name=appointment.service.name,
        collaborator_name=appointment.collaborator.full_name,
        starts_at=appointment.starts_at,
        ends_at=appointment.ends_at,
        status=appointment.status,
        checked_in_at=appointment.checked_in_at,
        can_checkin=not blocked and appointment.checked_in_at is None,
    )


@router.get(
    "/checkin/{slug}/{token}",
    response_model=PublicCheckinResponse,
    summary="Consulta pública de check-in",
)
async def public_checkin_get(
    slug: str,
    token: str,
    session: AsyncSession = Depends(get_session),
) -> PublicCheckinResponse:
    return await _checkin_response(
        session,
        slug=slug,
        token=token,
        mark=False,
    )


@router.post(
    "/checkin/{slug}/{token}",
    response_model=PublicCheckinResponse,
    summary="Confirma a chegada do cliente",
)
async def public_checkin_post(
    slug: str,
    token: str,
    session: AsyncSession = Depends(get_session),
) -> PublicCheckinResponse:
    return await _checkin_response(
        session,
        slug=slug,
        token=token,
        mark=True,
    )


@router.post(
    "/{slug}/magic-link",
    response_model=MagicLinkResponse,
    dependencies=[Depends(verify_internal_token)],
    summary="Gera link mágico para o WhatsApp (interno)",
)
async def create_magic_link_endpoint(
    slug: str,
    body: MagicLinkRequest,
    session: AsyncSession = Depends(get_session),
    redis: Redis = Depends(get_redis),
) -> MagicLinkResponse:
    try:
        return await create_magic_link(
            session,
            redis,
            slug=slug,
            phone=body.phone,
        )
    except (PublicTenantNotFoundError, PublicBookingError) as exc:
        raise _map_public_error(exc) from exc


@router.get(
    "/{slug}/context",
    response_model=PublicContextResponse,
    summary="Contexto público do link (clínica, serviços e profissionais)",
)
async def public_context_endpoint(
    slug: str,
    t: str = Query(...),
    session: AsyncSession = Depends(get_session),
    redis: Redis = Depends(get_redis),
) -> PublicContextResponse:
    try:
        return await get_public_context(
            session,
            redis,
            slug=slug,
            token=t,
        )
    except (
        InvalidMagicLinkError,
        PublicTenantNotFoundError,
        PublicBookingError,
    ) as exc:
        raise _map_public_error(exc) from exc


@router.get(
    "/{slug}/availability",
    response_model=AvailabilityResponse,
    summary="Disponibilidade pública (somente horários livres)",
)
async def public_availability_endpoint(
    slug: str,
    t: str = Query(...),
    service_id: UUID = Query(...),
    collaborator_id: UUID | None = Query(None),
    day: date = Query(..., alias="date"),
    session: AsyncSession = Depends(get_session),
    redis: Redis = Depends(get_redis),
) -> AvailabilityResponse:
    try:
        return await public_availability(
            session,
            redis,
            slug=slug,
            token=t,
            service_id=service_id,
            collaborator_id=collaborator_id,
            day=day,
        )
    except (
        InvalidMagicLinkError,
        PublicTenantNotFoundError,
        PublicBookingError,
        InvalidAppointmentError,
    ) as exc:
        raise _map_public_error(exc) from exc


@router.post(
    "/{slug}/subscriptions",
    response_model=PublicSubscriptionResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Contrata plano de assinatura pelo link mágico",
)
async def public_create_subscription_endpoint(
    slug: str,
    body: PublicSubscriptionCreateRequest,
    t: str = Query(...),
    session: AsyncSession = Depends(get_session),
    redis: Redis = Depends(get_redis),
) -> PublicSubscriptionResponse:
    try:
        return await public_create_subscription(
            session,
            redis,
            slug=slug,
            token=t,
            plan_id=body.plan_id,
            full_name=body.full_name,
        )
    except (
        InvalidMagicLinkError,
        PublicTenantNotFoundError,
        PublicBookingError,
        PublicBookingConflictError,
    ) as exc:
        raise _map_public_error(exc) from exc


@router.get(
    "/{slug}/payments/{payment_id}",
    response_model=PublicPaymentConfirmResponse,
    summary="Consulta o status do próprio pagamento Pix",
)
async def public_payment_status_endpoint(
    slug: str,
    payment_id: UUID,
    t: str = Query(...),
    session: AsyncSession = Depends(get_session),
    redis: Redis = Depends(get_redis),
) -> PublicPaymentConfirmResponse:
    try:
        return await public_get_payment(
            session,
            redis,
            slug=slug,
            token=t,
            payment_id=payment_id,
        )
    except (
        InvalidMagicLinkError,
        PublicTenantNotFoundError,
        PublicBookingError,
        PaymentNotFoundError,
    ) as exc:
        raise _map_public_error(exc) from exc


@router.post(
    "/{slug}/payments/{payment_id}/mock-confirm",
    response_model=PublicPaymentConfirmResponse,
    summary="Confirma o Pix no provider mock (somente dev)",
)
async def public_payment_mock_confirm_endpoint(
    slug: str,
    payment_id: UUID,
    t: str = Query(...),
    session: AsyncSession = Depends(get_session),
    redis: Redis = Depends(get_redis),
) -> PublicPaymentConfirmResponse:
    try:
        return await public_confirm_mock_payment(
            session,
            redis,
            slug=slug,
            token=t,
            payment_id=payment_id,
        )
    except (
        InvalidMagicLinkError,
        PublicTenantNotFoundError,
        PublicBookingError,
        PublicBookingConflictError,
        PaymentNotFoundError,
    ) as exc:
        raise _map_public_error(exc) from exc


@router.get(
    "/{slug}/appointments",
    response_model=list[PublicSelfAppointmentResponse],
    summary="Lista os próprios agendamentos pelo link mágico",
)
async def public_list_self_appointments_endpoint(
    slug: str,
    t: str = Query(...),
    session: AsyncSession = Depends(get_session),
    redis: Redis = Depends(get_redis),
) -> list[PublicSelfAppointmentResponse]:
    try:
        return await public_list_self_appointments(
            session,
            redis,
            slug=slug,
            token=t,
        )
    except (
        InvalidMagicLinkError,
        PublicTenantNotFoundError,
        PublicBookingError,
    ) as exc:
        raise _map_public_error(exc) from exc


@router.get(
    "/{slug}/benefits",
    response_model=PublicClientBenefitsResponse,
    summary="Créditos e cotas ativos do próprio cliente",
)
async def public_client_benefits_endpoint(
    slug: str,
    t: str = Query(...),
    session: AsyncSession = Depends(get_session),
    redis: Redis = Depends(get_redis),
) -> PublicClientBenefitsResponse:
    try:
        return await public_client_benefits(
            session,
            redis,
            slug=slug,
            token=t,
        )
    except (
        InvalidMagicLinkError,
        PublicTenantNotFoundError,
        PublicBookingError,
    ) as exc:
        raise _map_public_error(exc) from exc


@router.post(
    "/{slug}/appointments/{appointment_id}/confirm",
    response_model=PublicSelfAppointmentResponse,
    summary="Confirma o próprio agendamento",
)
async def public_confirm_self_appointment_endpoint(
    slug: str,
    appointment_id: UUID,
    request: Request,
    t: str = Query(...),
    session: AsyncSession = Depends(get_session),
    redis: Redis = Depends(get_redis),
) -> PublicSelfAppointmentResponse:
    try:
        return await public_confirm_self_appointment(
            session,
            redis,
            slug=slug,
            token=t,
            appointment_id=appointment_id,
            ip_address=client_ip(request),
        )
    except (
        InvalidMagicLinkError,
        PublicTenantNotFoundError,
        PublicBookingError,
        PublicAppointmentNotFoundError,
        PublicBookingConflictError,
    ) as exc:
        raise _map_public_error(exc) from exc


@router.post(
    "/{slug}/appointments/{appointment_id}/cancel",
    response_model=PublicSelfAppointmentResponse,
    summary="Cancela o próprio agendamento",
)
async def public_cancel_self_appointment_endpoint(
    slug: str,
    appointment_id: UUID,
    request: Request,
    t: str = Query(...),
    session: AsyncSession = Depends(get_session),
    redis: Redis = Depends(get_redis),
) -> PublicSelfAppointmentResponse:
    try:
        return await public_cancel_self_appointment(
            session,
            redis,
            slug=slug,
            token=t,
            appointment_id=appointment_id,
            ip_address=client_ip(request),
        )
    except (
        InvalidMagicLinkError,
        PublicTenantNotFoundError,
        PublicBookingError,
        PublicAppointmentNotFoundError,
        PublicBookingConflictError,
    ) as exc:
        raise _map_public_error(exc) from exc


@router.post(
    "/{slug}/appointments/{appointment_id}/reschedule",
    response_model=PublicSelfAppointmentResponse,
    summary="Reagenda o próprio agendamento",
)
async def public_reschedule_self_appointment_endpoint(
    slug: str,
    appointment_id: UUID,
    body: PublicRescheduleRequest,
    request: Request,
    t: str = Query(...),
    session: AsyncSession = Depends(get_session),
    redis: Redis = Depends(get_redis),
) -> PublicSelfAppointmentResponse:
    try:
        return await public_reschedule_self_appointment(
            session,
            redis,
            slug=slug,
            token=t,
            appointment_id=appointment_id,
            starts_at=body.starts_at,
            ip_address=client_ip(request),
        )
    except (
        InvalidMagicLinkError,
        PublicTenantNotFoundError,
        PublicBookingError,
        PublicAppointmentNotFoundError,
        PublicBookingConflictError,
        InvalidAppointmentError,
        AgendaBusyError,
        SlotUnavailableError,
    ) as exc:
        raise _map_public_error(exc) from exc


@router.post(
    "/{slug}/appointments",
    response_model=PublicAppointmentResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Agendamento público via link mágico",
)
async def public_create_appointment_endpoint(
    slug: str,
    body: PublicAppointmentCreateRequest,
    t: str = Query(...),
    session: AsyncSession = Depends(get_session),
    redis: Redis = Depends(get_redis),
) -> PublicAppointmentResponse:
    try:
        return await public_create_appointment(
            session,
            redis,
            slug=slug,
            token=t,
            service_id=body.service_id,
            collaborator_id=body.collaborator_id,
            starts_at=body.starts_at,
            full_name=body.full_name,
        )
    except (
        InvalidMagicLinkError,
        PublicTenantNotFoundError,
        PublicBookingError,
        PublicBookingConflictError,
        InvalidAppointmentError,
        AgendaBusyError,
        QuotaUnavailableError,
        SlotUnavailableError,
    ) as exc:
        raise _map_public_error(exc) from exc

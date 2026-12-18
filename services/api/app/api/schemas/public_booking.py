"""Contratos públicos do link mágico (sem login)."""

from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, Field

from app.api.schemas.payments import PublicPaymentResponse
from app.api.schemas.subscriptions import (
    PublicSubscriptionPlanResponse,
    PublicSubscriptionResponse,
)
from app.models import AppointmentStatus


class MagicLinkRequest(BaseModel):
    """Telefone validado pelo roteador determinístico do WhatsApp."""

    phone: str = Field(min_length=10, max_length=20)


class MagicLinkResponse(BaseModel):
    """Link e validade do token mágico."""

    url: str
    expires_in: int


class PublicServiceResponse(BaseModel):
    """Serviço visível no link público (sem dados internos)."""

    id: UUID
    name: str
    duration_minutes: int
    price: Decimal | None


class PublicProfessionalResponse(BaseModel):
    """Profissional visível no link público."""

    id: UUID
    full_name: str


class PublicContextResponse(BaseModel):
    """Contexto do link: clínica, serviços e profissionais."""

    tenant_name: str
    tenant_slug: str
    client_name: str | None
    theme_primary_color: str
    locale: str
    services: list[PublicServiceResponse]
    professionals: list[PublicProfessionalResponse]
    plans: list[PublicSubscriptionPlanResponse]
    subscription: PublicSubscriptionResponse | None


class PublicAppointmentCreateRequest(BaseModel):
    """Agendamento feito pelo cliente final via link mágico.

    `collaborator_id` nulo significa "qualquer profissional": o backend escolhe
    um colaborador elegível e livre no horário, mantendo as mesmas travas
    anti-conflito (Redis lock + EXCLUDE gist).
    """

    service_id: UUID
    collaborator_id: UUID | None = None
    starts_at: datetime
    full_name: str = Field(min_length=2, max_length=255)


class PublicAppointmentResponse(BaseModel):
    """Retorno público do agendamento (sem score/bloqueio)."""

    id: UUID
    starts_at: datetime
    ends_at: datetime
    status: AppointmentStatus
    service_name: str
    collaborator_name: str
    deposit_amount: Decimal | None
    used_subscription: bool
    payment: PublicPaymentResponse | None


class PublicCheckinResponse(BaseModel):
    """Dados mínimos da página pública de check-in."""

    tenant_name: str
    client_name: str
    service_name: str
    collaborator_name: str
    starts_at: datetime
    ends_at: datetime
    status: AppointmentStatus
    checked_in_at: datetime | None
    can_checkin: bool


class PublicRescheduleRequest(BaseModel):
    """Novo horário escolhido pelo próprio cliente."""

    starts_at: datetime


class PublicSelfAppointmentResponse(BaseModel):
    """Agendamento do próprio cliente no autoatendimento (Zero-Leak)."""

    id: UUID
    service_id: UUID
    service_name: str
    collaborator_id: UUID
    collaborator_name: str
    starts_at: datetime
    ends_at: datetime
    status: AppointmentStatus
    deposit_amount: Decimal | None
    used_subscription: bool
    checked_in_at: datetime | None
    checkin_url: str | None


class PublicCreditResponse(BaseModel):
    """Crédito ativo do próprio cliente (sem IDs internos)."""

    amount: Decimal
    used_amount: Decimal
    remaining_amount: Decimal
    reason: str
    reference: str
    expires_at: date
    is_available: bool


class PublicClientBenefitsResponse(BaseModel):
    """Plano/cotas e créditos ativos do próprio cliente."""

    subscription: PublicSubscriptionResponse | None
    credits: list[PublicCreditResponse]

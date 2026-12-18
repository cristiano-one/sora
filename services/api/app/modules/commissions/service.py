"""Resolução de comissão com precedência explícita.

Ordem (a primeira definida vence, sem somar níveis):
1. regra específica do profissional para o serviço/produto;
2. padrão do profissional;
3. padrão da empresa.
"""

from dataclasses import dataclass
from decimal import Decimal
from enum import StrEnum
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Appointment,
    CommissionBase,
    CommissionRule,
    CommissionTargetType,
    InventoryItem,
    Sale,
    SaleItem,
    Service,
    TenantSettings,
    User,
)

CENT = Decimal("0.01")
ZERO = Decimal("0.00")


class CommissionSource(StrEnum):
    """Origem da regra aplicada (para auditoria/explicação)."""

    SERVICE_RULE = "SERVICE_RULE"
    PRODUCT_RULE = "PRODUCT_RULE"
    SERVICE_DEFAULT = "SERVICE_DEFAULT"
    PRODUCT_DEFAULT = "PRODUCT_DEFAULT"
    PROFESSIONAL_DEFAULT = "PROFESSIONAL_DEFAULT"
    TENANT_DEFAULT = "TENANT_DEFAULT"
    NONE = "NONE"
    SNAPSHOT = "SNAPSHOT"


@dataclass(frozen=True)
class CommissionResolution:
    """Comissão calculada e os parâmetros que a originaram."""

    amount: Decimal
    base_amount: Decimal
    percentage: Decimal | None
    base: CommissionBase
    source: CommissionSource
    rule_id: UUID | None = None


@dataclass(frozen=True)
class CommissionContext:
    """Configurações e regras carregadas uma vez por operação."""

    settings: TenantSettings | None
    rules: dict[tuple[CommissionTargetType, UUID, UUID], CommissionRule]


async def load_commission_context(
    session: AsyncSession,
    *,
    tenant_id: UUID | None = None,
) -> CommissionContext:
    if tenant_id is None:
        settings = await session.scalar(select(TenantSettings).limit(1))
        tenant_id = settings.tenant_id if settings is not None else None
    else:
        settings = await session.get(TenantSettings, tenant_id)
    if tenant_id is None:
        return CommissionContext(settings=settings, rules={})
    rows = (
        await session.scalars(
            select(CommissionRule).where(
                CommissionRule.tenant_id == tenant_id,
                CommissionRule.is_active.is_(True),
            )
        )
    ).all()
    rules: dict[tuple[CommissionTargetType, UUID, UUID], CommissionRule] = {}
    for rule in rows:
        target_id = rule.service_id or rule.inventory_item_id
        if target_id is None:
            continue
        rules[(rule.target_type, target_id, rule.user_id)] = rule
    return CommissionContext(settings=settings, rules=rules)


def _base_amount(gross: Decimal, cost: Decimal, base: CommissionBase) -> Decimal:
    if base == CommissionBase.NET:
        return max(gross - cost, ZERO)
    return max(gross, ZERO)


def _calculate(
    *,
    gross: Decimal,
    cost: Decimal,
    percentage: Decimal | None,
    base: CommissionBase,
    source: CommissionSource,
    rule_id: UUID | None = None,
) -> CommissionResolution:
    base_amount = _base_amount(gross, cost, base)
    amount = (
        base_amount * percentage / Decimal("100")
        if percentage is not None
        else ZERO
    )
    return CommissionResolution(
        amount=amount.quantize(CENT),
        base_amount=base_amount.quantize(CENT),
        percentage=percentage,
        base=base,
        source=source,
        rule_id=rule_id,
    )


def resolve_commission(
    context: CommissionContext,
    user: User,
    *,
    gross: Decimal,
    cost: Decimal = ZERO,
    service: Service | None = None,
    product: InventoryItem | None = None,
) -> CommissionResolution:
    """Resolve a comissão pela regra mais específica disponível.

    Produto só gera comissão quando o profissional está habilitado no cadastro.
    """
    if product is not None and not bool(
        getattr(user, "can_earn_product_commission", False)
    ):
        return _calculate(
            gross=gross,
            cost=cost,
            percentage=None,
            base=CommissionBase.GROSS,
            source=CommissionSource.NONE,
        )

    target: tuple[CommissionTargetType, UUID] | None = None
    if service is not None:
        target = (CommissionTargetType.SERVICE, service.id)
    elif product is not None:
        target = (CommissionTargetType.PRODUCT, product.id)

    if target is not None:
        rule = context.rules.get((target[0], target[1], user.id))
        if rule is not None:
            source = (
                CommissionSource.SERVICE_RULE
                if target[0] == CommissionTargetType.SERVICE
                else CommissionSource.PRODUCT_RULE
            )
            return _calculate(
                gross=gross,
                cost=cost,
                percentage=rule.percentage,
                base=rule.base,
                source=source,
                rule_id=rule.id,
            )

    if service is not None and service.commission_percentage is not None:
        return _calculate(
            gross=gross,
            cost=cost,
            percentage=service.commission_percentage,
            base=service.commission_base,
            source=CommissionSource.SERVICE_DEFAULT,
        )

    if product is not None and product.commission_percentage is not None:
        return _calculate(
            gross=gross,
            cost=cost,
            percentage=product.commission_percentage,
            base=product.commission_base,
            source=CommissionSource.PRODUCT_DEFAULT,
        )

    if user.commission_percentage is not None:
        return _calculate(
            gross=gross,
            cost=cost,
            percentage=user.commission_percentage,
            base=user.commission_base,
            source=CommissionSource.PROFESSIONAL_DEFAULT,
        )

    settings = context.settings
    if (
        settings is not None
        and settings.default_commission_percentage is not None
    ):
        return _calculate(
            gross=gross,
            cost=cost,
            percentage=settings.default_commission_percentage,
            base=settings.default_commission_base,
            source=CommissionSource.TENANT_DEFAULT,
        )

    return _calculate(
        gross=gross,
        cost=cost,
        percentage=None,
        base=CommissionBase.GROSS,
        source=CommissionSource.NONE,
    )


async def snapshot_appointment_commission(
    session: AsyncSession,
    appointment: Appointment,
    *,
    context: CommissionContext | None = None,
) -> CommissionResolution | None:
    """Congela a comissão do atendimento concluído."""
    if appointment.status.value != "COMPLETED":
        appointment.commission_amount = None
        appointment.commission_rule_id = None
        return None

    context = context or await load_commission_context(
        session,
        tenant_id=appointment.tenant_id,
    )
    resolution = resolve_commission(
        context,
        appointment.collaborator,
        gross=appointment.service.price,
        cost=appointment.service.cost,
        service=appointment.service,
    )
    appointment.commission_amount = resolution.amount
    appointment.commission_rule_id = resolution.rule_id
    return resolution


async def snapshot_sale_item_commission(
    session: AsyncSession,
    sale: Sale,
    item: SaleItem,
    *,
    context: CommissionContext | None = None,
) -> CommissionResolution | None:
    """Congela a comissão de um item de comanda paga."""
    if sale.collaborator_id is None:
        item.commission_amount = None
        item.commission_rule_id = None
        return None

    collaborator = await session.get(User, sale.collaborator_id)
    if collaborator is None:
        item.commission_amount = None
        item.commission_rule_id = None
        return None

    context = context or await load_commission_context(
        session,
        tenant_id=sale.tenant_id,
    )
    service = (
        await session.get(Service, item.service_id)
        if item.service_id is not None
        else None
    )
    product = (
        await session.get(InventoryItem, item.inventory_item_id)
        if item.inventory_item_id is not None
        else None
    )
    resolution = resolve_commission(
        context,
        collaborator,
        gross=item.total,
        cost=item.cost,
        service=service,
        product=product,
    )
    item.commission_amount = resolution.amount
    item.commission_rule_id = resolution.rule_id
    return resolution

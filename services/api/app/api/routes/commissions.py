"""Endpoints de regras específicas de comissão."""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.schemas.commissions import (
    CommissionRuleResponse,
    CommissionRuleUpsertRequest,
)
from app.core.audit import client_ip, record_audit
from app.core.auth.dependencies import (
    Principal,
    get_tenant_session,
    require_roles,
)
from app.db.rls import set_tenant_context
from app.models import (
    CommissionRule,
    CommissionTargetType,
    InventoryItem,
    Service,
    User,
    UserRole,
)

router = APIRouter(prefix="/commission-rules", tags=["commissions"])

_require_manager = require_roles(UserRole.OWNER, UserRole.ADMIN)


@router.get(
    "",
    response_model=list[CommissionRuleResponse],
    summary="Lista regras específicas de comissão",
)
async def list_commission_rules(
    target_type: CommissionTargetType | None = None,
    service_id: UUID | None = None,
    inventory_item_id: UUID | None = None,
    user_id: UUID | None = None,
    principal: Principal = Depends(_require_manager),
    session: AsyncSession = Depends(get_tenant_session),
) -> list[CommissionRule]:
    statement = select(CommissionRule).where(
        CommissionRule.tenant_id == principal.tenant_id
    )
    if target_type is not None:
        statement = statement.where(CommissionRule.target_type == target_type)
    if service_id is not None:
        statement = statement.where(CommissionRule.service_id == service_id)
    if inventory_item_id is not None:
        statement = statement.where(
            CommissionRule.inventory_item_id == inventory_item_id
        )
    if user_id is not None:
        statement = statement.where(CommissionRule.user_id == user_id)
    return list(
        (
            await session.scalars(
                statement.order_by(CommissionRule.created_at)
            )
        ).all()
    )


@router.put(
    "",
    response_model=CommissionRuleResponse,
    summary="Cria ou atualiza uma regra específica",
)
async def upsert_commission_rule(
    body: CommissionRuleUpsertRequest,
    request: Request,
    principal: Principal = Depends(_require_manager),
    session: AsyncSession = Depends(get_tenant_session),
) -> CommissionRule:
    await set_tenant_context(session, principal.tenant_id)
    user = await session.get(User, body.user_id)
    if user is None or user.tenant_id != principal.tenant_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Profissional não encontrado",
        )

    if body.target_type == CommissionTargetType.SERVICE:
        assert body.service_id is not None
        service = await session.get(Service, body.service_id)
        if service is None or service.tenant_id != principal.tenant_id:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Serviço não encontrado",
            )
        target_filter = CommissionRule.service_id == body.service_id
    else:
        assert body.inventory_item_id is not None
        product = await session.get(InventoryItem, body.inventory_item_id)
        if product is None or product.tenant_id != principal.tenant_id:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Produto não encontrado",
            )
        target_filter = (
            CommissionRule.inventory_item_id == body.inventory_item_id
        )

    rule = await session.scalar(
        select(CommissionRule).where(
            CommissionRule.tenant_id == principal.tenant_id,
            CommissionRule.user_id == body.user_id,
            CommissionRule.target_type == body.target_type,
            target_filter,
        )
    )
    if rule is None:
        rule = CommissionRule(
            tenant_id=principal.tenant_id,
            user_id=body.user_id,
            target_type=body.target_type,
            service_id=body.service_id,
            inventory_item_id=body.inventory_item_id,
        )
        session.add(rule)

    rule.percentage = body.percentage
    rule.base = body.base
    rule.is_active = body.is_active
    await session.commit()
    await set_tenant_context(session, principal.tenant_id)
    await record_audit(
        session,
        tenant_id=principal.tenant_id,
        actor=principal,
        action="commission_rule.upsert",
        resource_type="commission_rule",
        resource_id=rule.id,
        ip_address=client_ip(request),
        details={
            "target_type": body.target_type.value,
            "user_id": str(body.user_id),
            "percentage": str(body.percentage),
            "base": body.base.value,
        },
    )
    await set_tenant_context(session, principal.tenant_id)
    await session.refresh(rule)
    return rule


@router.delete(
    "/{rule_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove uma regra específica",
)
async def delete_commission_rule(
    rule_id: UUID,
    request: Request,
    principal: Principal = Depends(_require_manager),
    session: AsyncSession = Depends(get_tenant_session),
) -> None:
    rule = await session.get(CommissionRule, rule_id)
    if rule is None or rule.tenant_id != principal.tenant_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Regra não encontrada",
        )
    await session.delete(rule)
    await session.commit()
    await set_tenant_context(session, principal.tenant_id)
    await record_audit(
        session,
        tenant_id=principal.tenant_id,
        actor=principal,
        action="commission_rule.delete",
        resource_type="commission_rule",
        resource_id=rule_id,
        ip_address=client_ip(request),
    )

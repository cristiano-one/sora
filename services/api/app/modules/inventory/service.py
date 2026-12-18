"""Regras de estoque de insumos."""

from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.schemas.inventory import (
    InventoryItemCreateRequest,
    StockMovementCreateRequest,
)
from app.models import (
    InventoryItem,
    InventoryItemKind,
    StockMovement,
    StockMovementType,
)


class InventoryNotFoundError(Exception):
    """Insumo inexistente no tenant atual."""


class InventoryConflictError(Exception):
    """Nome de insumo já utilizado."""


class InventoryValidationError(Exception):
    """Saldo ou movimentação inválida."""


async def list_items(session: AsyncSession) -> list[InventoryItem]:
    return list((await session.scalars(select(InventoryItem).order_by(InventoryItem.name))).all())


async def get_item(
    session: AsyncSession,
    item_id: UUID,
) -> InventoryItem:
    item = await session.get(InventoryItem, item_id)
    if item is None:
        raise InventoryNotFoundError
    return item


async def create_item(
    session: AsyncSession,
    *,
    tenant_id: UUID,
    body: InventoryItemCreateRequest,
) -> InventoryItem:
    sku = body.sku.strip() if body.sku and body.sku.strip() else None
    item = InventoryItem(
        id=uuid4(),
        tenant_id=tenant_id,
        name=body.name.strip(),
        sku=sku,
        kind=body.kind,
        unit=body.unit.strip(),
        quantity=body.quantity,
        min_quantity=body.min_quantity,
        unit_cost=body.unit_cost,
        sale_price=(
            body.sale_price if body.sale_price is not None else body.unit_cost
        ),
        commission_percentage=body.commission_percentage,
        commission_base=body.commission_base,
        is_active=body.is_active,
    )
    if item.kind == InventoryItemKind.PRODUCT and item.sale_price <= 0:
        raise InventoryValidationError(
            "Informe um preço de venda maior que zero para produto vendável"
        )
    session.add(item)
    try:
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        raise InventoryConflictError from exc
    return item


async def update_item(
    session: AsyncSession,
    *,
    item: InventoryItem,
    changes: dict[str, object],
) -> InventoryItem:
    for field in (
        "name",
        "sku",
        "kind",
        "unit",
        "min_quantity",
        "unit_cost",
        "sale_price",
        "commission_percentage",
        "commission_base",
        "is_active",
    ):
        if field in changes:
            value = changes[field]
            if value is None and field in {
                "name",
                "kind",
                "unit",
                "min_quantity",
                "unit_cost",
                "sale_price",
                "commission_base",
                "is_active",
            }:
                continue
            if field == "name" and isinstance(value, str):
                value = value.strip()
            if field == "sku":
                value = (
                    str(value).strip()
                    if isinstance(value, str) and value.strip()
                    else None
                )
            setattr(item, field, value)
    if item.kind == InventoryItemKind.PRODUCT and item.sale_price <= 0:
        await session.rollback()
        raise InventoryValidationError(
            "Informe um preço de venda maior que zero para produto vendável"
        )
    try:
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        raise InventoryConflictError from exc
    return item


async def delete_item(
    session: AsyncSession,
    *,
    item: InventoryItem,
) -> None:
    await session.delete(item)
    await session.commit()


def _signed_delta(kind: str, quantity: Decimal) -> Decimal:
    if kind == StockMovementType.IN.value:
        return quantity
    if kind == StockMovementType.OUT.value:
        return -quantity
    return Decimal("0")


def _movement_fields(
    body: StockMovementCreateRequest,
) -> dict[str, object]:
    return {
        "kind": body.kind.value,
        "quantity": body.quantity,
        "reason": body.reason.strip() if body.reason else None,
        "document_type": (
            body.document_type.value if body.document_type else None
        ),
        "document_number": (
            body.document_number.strip() if body.document_number else None
        ),
        "document_series": (
            body.document_series.strip() if body.document_series else None
        ),
        "supplier_name": (
            body.supplier_name.strip() if body.supplier_name else None
        ),
        "supplier_tax_id": (
            body.supplier_tax_id.strip() if body.supplier_tax_id else None
        ),
        "issue_date": body.issue_date,
        "total_amount": body.total_amount,
        "payment_method": (
            body.payment_method.value if body.payment_method else None
        ),
        "access_key": body.access_key,
    }


async def get_movement(
    session: AsyncSession,
    *,
    item: InventoryItem,
    movement_id: UUID,
) -> StockMovement:
    movement = await session.get(StockMovement, movement_id)
    if movement is None or movement.item_id != item.id:
        raise InventoryNotFoundError
    return movement


async def add_movement(
    session: AsyncSession,
    *,
    item: InventoryItem,
    actor_id: UUID,
    body: StockMovementCreateRequest,
) -> StockMovement:
    quantity = Decimal(body.quantity)
    previous_quantity = item.quantity
    if body.kind == StockMovementType.IN:
        item.quantity += quantity
    elif body.kind == StockMovementType.OUT:
        if quantity > item.quantity:
            raise InventoryValidationError("Saldo insuficiente para a saída")
        item.quantity -= quantity
    else:
        item.quantity = quantity

    movement = StockMovement(
        id=uuid4(),
        tenant_id=item.tenant_id,
        item_id=item.id,
        previous_quantity=previous_quantity,
        created_by=actor_id,
        **_movement_fields(body),
    )
    session.add(movement)
    await session.commit()
    return movement


async def update_movement(
    session: AsyncSession,
    *,
    item: InventoryItem,
    movement: StockMovement,
    body: StockMovementCreateRequest,
) -> StockMovement:
    old_kind = str(movement.kind)
    new_kind = body.kind.value
    old_is_adjustment = old_kind == StockMovementType.ADJUSTMENT.value
    new_is_adjustment = new_kind == StockMovementType.ADJUSTMENT.value
    if old_is_adjustment != new_is_adjustment:
        raise InventoryValidationError(
            "Não é possível converter ajuste em entrada/saída; "
            "exclua o ajuste e registre outra movimentação"
        )
    if old_is_adjustment:
        if movement.previous_quantity is None:
            raise InventoryValidationError(
                "Ajuste legado sem saldo anterior não pode ser editado; "
                "registre um novo ajuste"
            )
        new_quantity = item.quantity + (body.quantity - movement.quantity)
    else:
        old_delta = _signed_delta(old_kind, Decimal(movement.quantity))
        new_delta = _signed_delta(new_kind, Decimal(body.quantity))
        new_quantity = item.quantity - old_delta + new_delta
    if new_quantity < 0:
        raise InventoryValidationError(
            "A alteração deixaria o saldo negativo. Ajuste o estoque "
            "antes de editar esta movimentação."
        )
    item.quantity = new_quantity
    for field, value in _movement_fields(body).items():
        setattr(movement, field, value)
    await session.commit()
    return movement


async def delete_movement(
    session: AsyncSession,
    *,
    item: InventoryItem,
    movement: StockMovement,
) -> None:
    old_kind = str(movement.kind)
    if old_kind == StockMovementType.ADJUSTMENT.value:
        if movement.previous_quantity is None:
            raise InventoryValidationError(
                "Ajuste legado sem saldo anterior não pode ser excluído; "
                "registre um novo ajuste"
            )
        new_quantity = (
            item.quantity + movement.previous_quantity - movement.quantity
        )
    else:
        old_delta = _signed_delta(old_kind, Decimal(movement.quantity))
        new_quantity = item.quantity - old_delta
    if new_quantity < 0:
        raise InventoryValidationError(
            "Excluir esta movimentação deixaria o saldo negativo. "
            "Ajuste o estoque antes."
        )
    item.quantity = new_quantity
    await session.delete(movement)
    await session.commit()


async def list_movements(
    session: AsyncSession,
    *,
    item: InventoryItem,
    limit: int = 50,
) -> list[StockMovement]:
    return list(
        (
            await session.scalars(
                select(StockMovement)
                .where(StockMovement.item_id == item.id)
                .order_by(StockMovement.created_at.desc())
                .limit(limit)
            )
        ).all()
    )

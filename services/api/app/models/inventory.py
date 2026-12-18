"""Modelos de estoque de insumos e movimentações."""

import enum
from datetime import UTC, date, datetime
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.models.user import CommissionBase


class InventoryItemKind(enum.StrEnum):
    """Finalidade do item de estoque."""

    PRODUCT = "PRODUCT"
    SUPPLY = "SUPPLY"


class StockMovementType(enum.StrEnum):
    """Tipos de movimentação de estoque."""

    IN = "IN"
    OUT = "OUT"
    ADJUSTMENT = "ADJUSTMENT"


class StockDocumentType(enum.StrEnum):
    """Documento de compra vinculado a uma entrada de estoque."""

    NFE = "NFE"
    RECEIPT = "RECEIPT"
    OTHER = "OTHER"


class StockPaymentMethod(enum.StrEnum):
    """Forma de pagamento da compra."""

    CASH = "CASH"
    PIX = "PIX"
    CARD = "CARD"
    TRANSFER = "TRANSFER"
    BOLETO = "BOLETO"
    OTHER = "OTHER"


class InventoryItem(Base):
    """Insumo controlado pela clínica."""

    __tablename__ = "inventory_items"
    __table_args__ = (
        UniqueConstraint(
            "tenant_id",
            "name",
            name="uq_inventory_items_tenant_id_name",
        ),
        UniqueConstraint(
            "tenant_id",
            "sku",
            name="uq_inventory_items_tenant_id_sku",
        ),
        CheckConstraint(
            "quantity >= 0 AND min_quantity >= 0 AND unit_cost >= 0",
            name="ck_inventory_items_values",
        ),
        CheckConstraint(
            "sale_price >= 0",
            name="ck_inventory_items_sale_price",
        ),
        CheckConstraint(
            "commission_percentage IS NULL OR "
            "(commission_percentage >= 0 AND commission_percentage <= 100)",
            name="ck_inventory_items_commission_percentage",
        ),
    )

    id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    tenant_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("tenants.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    sku: Mapped[str | None] = mapped_column(String(64), nullable=True)
    kind: Mapped[InventoryItemKind] = mapped_column(
        Enum(
            InventoryItemKind,
            name="inventory_item_kind",
            native_enum=True,
        ),
        nullable=False,
        default=InventoryItemKind.SUPPLY,
        server_default=text("'SUPPLY'"),
    )
    unit: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="un",
        server_default=text("'un'"),
    )
    quantity: Mapped[Decimal] = mapped_column(
        Numeric(12, 3),
        nullable=False,
        default=Decimal("0"),
        server_default=text("0"),
    )
    min_quantity: Mapped[Decimal] = mapped_column(
        Numeric(12, 3),
        nullable=False,
        default=Decimal("0"),
        server_default=text("0"),
    )
    unit_cost: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        nullable=False,
        default=Decimal("0"),
        server_default=text("0"),
    )
    sale_price: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        nullable=False,
        default=Decimal("0"),
        server_default=text("0"),
    )
    commission_percentage: Mapped[Decimal | None] = mapped_column(
        Numeric(5, 2),
        nullable=True,
    )
    commission_base: Mapped[CommissionBase] = mapped_column(
        Enum(CommissionBase, name="commission_base", native_enum=True),
        nullable=False,
        default=CommissionBase.GROSS,
        server_default=text("'GROSS'"),
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("true"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(UTC),
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class StockMovement(Base):
    """Entrada, saída ou ajuste de um insumo."""

    __tablename__ = "stock_movements"
    __table_args__ = (
        CheckConstraint("quantity >= 0", name="ck_stock_movements_quantity"),
        CheckConstraint(
            "total_amount IS NULL OR total_amount >= 0",
            name="ck_stock_movements_total_amount",
        ),
    )

    id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    tenant_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("tenants.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    item_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("inventory_items.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    quantity: Mapped[Decimal] = mapped_column(Numeric(12, 3), nullable=False)
    previous_quantity: Mapped[Decimal | None] = mapped_column(
        Numeric(12, 3),
        nullable=True,
    )
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    document_type: Mapped[str | None] = mapped_column(
        String(20),
        nullable=True,
    )
    document_number: Mapped[str | None] = mapped_column(
        String(60),
        nullable=True,
    )
    document_series: Mapped[str | None] = mapped_column(
        String(20),
        nullable=True,
    )
    supplier_name: Mapped[str | None] = mapped_column(
        String(255),
        nullable=True,
    )
    supplier_tax_id: Mapped[str | None] = mapped_column(
        String(20),
        nullable=True,
    )
    issue_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    total_amount: Mapped[Decimal | None] = mapped_column(
        Numeric(12, 2),
        nullable=True,
    )
    payment_method: Mapped[str | None] = mapped_column(
        String(30),
        nullable=True,
    )
    access_key: Mapped[str | None] = mapped_column(
        String(44),
        nullable=True,
    )
    created_by: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(UTC),
        server_default=func.now(),
    )

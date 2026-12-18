"""Regras específicas de comissão por serviço/produto e profissional."""

import enum
from datetime import datetime
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKey,
    Numeric,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.models.user import CommissionBase


class CommissionTargetType(enum.StrEnum):
    """Tipo de item que recebe uma regra de comissão."""

    SERVICE = "SERVICE"
    PRODUCT = "PRODUCT"


class CommissionRule(Base):
    """Overrides de comissão de um profissional para um serviço/produto.

    A precedência é resolvida em ``app.modules.commissions``:
    regra específica > padrão do profissional > padrão da empresa.
    """

    __tablename__ = "commission_rules"
    __table_args__ = (
        UniqueConstraint(
            "tenant_id",
            "user_id",
            "service_id",
            name="uq_commission_rules_service",
        ),
        UniqueConstraint(
            "tenant_id",
            "user_id",
            "inventory_item_id",
            name="uq_commission_rules_product",
        ),
        CheckConstraint(
            "(target_type = 'SERVICE' AND service_id IS NOT NULL "
            "AND inventory_item_id IS NULL) OR "
            "(target_type = 'PRODUCT' AND inventory_item_id IS NOT NULL "
            "AND service_id IS NULL)",
            name="ck_commission_rules_target",
        ),
        CheckConstraint(
            "percentage IS NULL OR (percentage >= 0 AND percentage <= 100)",
            name="ck_commission_rules_percentage",
        ),
        CheckConstraint(
            "percentage IS NOT NULL",
            name="ck_commission_rules_value",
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
    user_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    target_type: Mapped[CommissionTargetType] = mapped_column(
        Enum(CommissionTargetType, name="commission_target_type", native_enum=True),
        nullable=False,
    )
    service_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("services.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    inventory_item_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("inventory_items.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    percentage: Mapped[Decimal | None] = mapped_column(
        Numeric(5, 2),
        nullable=True,
    )
    base: Mapped[CommissionBase] = mapped_column(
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
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

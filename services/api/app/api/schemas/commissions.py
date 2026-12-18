"""Contratos de regras de comissão por profissional e item."""

from datetime import datetime
from decimal import Decimal
from typing import Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.models import CommissionBase, CommissionTargetType


class CommissionRuleUpsertRequest(BaseModel):
    """Cria/atualiza o override de um profissional para um serviço/produto."""

    target_type: CommissionTargetType
    service_id: UUID | None = None
    inventory_item_id: UUID | None = None
    user_id: UUID
    percentage: Decimal = Field(
        ge=0,
        le=100,
        max_digits=5,
        decimal_places=2,
    )
    base: CommissionBase = CommissionBase.GROSS
    is_active: bool = True

    @model_validator(mode="after")
    def _validate(self) -> Self:
        if self.target_type == CommissionTargetType.SERVICE and (
            self.service_id is None or self.inventory_item_id is not None
        ):
            raise ValueError("Regra de serviço exige apenas service_id")
        if self.target_type == CommissionTargetType.PRODUCT and (
            self.inventory_item_id is None or self.service_id is not None
        ):
            raise ValueError("Regra de produto exige apenas inventory_item_id")
        return self


class CommissionRuleResponse(BaseModel):
    """Regra específica persistida."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    target_type: CommissionTargetType
    service_id: UUID | None
    inventory_item_id: UUID | None
    user_id: UUID
    percentage: Decimal
    base: CommissionBase
    is_active: bool
    created_at: datetime
    updated_at: datetime

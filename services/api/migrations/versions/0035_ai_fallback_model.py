"""Modelo secundário de IA para limite de uso do provedor.

Revision ID: 0035_ai_fallback_model
Revises: 0034_drop_commission_fixed
Create Date: 2026-11-29

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0035_ai_fallback_model"
down_revision: str | None = "0034_drop_commission_fixed"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "tenant_settings",
        sa.Column("ai_fallback_model", sa.String(length=100), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("tenant_settings", "ai_fallback_model")

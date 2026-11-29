"""Comissão padrão no serviço/produto e habilitação de produto no usuário.

Revision ID: 0033_item_commission_defaults
Revises: 0032_commissions
Create Date: 2026-11-29

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0033_item_commission_defaults"
down_revision: str | None = "0032_commissions"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    for table in ("services", "inventory_items"):
        op.add_column(
            table,
            sa.Column("commission_percentage", sa.Numeric(5, 2), nullable=True),
        )
        op.add_column(
            table,
            sa.Column("commission_fixed", sa.Numeric(12, 2), nullable=True),
        )
        op.add_column(
            table,
            sa.Column(
                "commission_base",
                postgresql.ENUM(
                    "GROSS",
                    "NET",
                    name="commission_base",
                    create_type=False,
                ),
                server_default=sa.text("'GROSS'"),
                nullable=False,
            ),
        )
        op.create_check_constraint(
            f"ck_{table}_commission_percentage",
            table,
            "commission_percentage IS NULL OR "
            "(commission_percentage >= 0 AND commission_percentage <= 100)",
        )
        op.create_check_constraint(
            f"ck_{table}_commission_fixed",
            table,
            "commission_fixed IS NULL OR commission_fixed >= 0",
        )

    op.add_column(
        "users",
        sa.Column(
            "can_earn_product_commission",
            sa.Boolean(),
            server_default=sa.text("false"),
            nullable=False,
        ),
    )


def downgrade() -> None:
    op.drop_column("users", "can_earn_product_commission")

    for table in ("services", "inventory_items"):
        op.drop_constraint(
            f"ck_{table}_commission_fixed",
            table,
            type_="check",
        )
        op.drop_constraint(
            f"ck_{table}_commission_percentage",
            table,
            type_="check",
        )
        op.drop_column(table, "commission_base")
        op.drop_column(table, "commission_fixed")
        op.drop_column(table, "commission_percentage")

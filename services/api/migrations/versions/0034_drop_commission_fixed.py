"""Remove a comissão fixa; mantém apenas percentual.

Revision ID: 0034_drop_commission_fixed
Revises: 0033_item_commission_defaults
Create Date: 2026-11-29

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0034_drop_commission_fixed"
down_revision: str | None = "0033_item_commission_defaults"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_constraint(
        "ck_commission_rules_value",
        "commission_rules",
        type_="check",
    )
    op.drop_constraint(
        "ck_commission_rules_fixed",
        "commission_rules",
        type_="check",
    )
    op.drop_column("commission_rules", "fixed")
    # Regras antigas que só tinham valor fixo não têm representação no novo
    # modelo percentual; removemos para permitir a constraint e deixar o
    # fallback para o padrão do profissional/empresa.
    op.execute("DELETE FROM commission_rules WHERE percentage IS NULL")
    op.create_check_constraint(
        "ck_commission_rules_value",
        "commission_rules",
        "percentage IS NOT NULL",
    )

    op.drop_constraint(
        "ck_services_commission_fixed",
        "services",
        type_="check",
    )
    op.drop_column("services", "commission_fixed")

    op.drop_constraint(
        "ck_inventory_items_commission_fixed",
        "inventory_items",
        type_="check",
    )
    op.drop_column("inventory_items", "commission_fixed")

    op.drop_constraint(
        "ck_tenant_settings_default_commission_fixed",
        "tenant_settings",
        type_="check",
    )
    op.drop_column("tenant_settings", "default_commission_fixed")

    op.drop_column("users", "commission_fixed")


def downgrade() -> None:
    op.add_column(
        "users",
        sa.Column("commission_fixed", sa.Numeric(12, 2), nullable=True),
    )

    op.add_column(
        "tenant_settings",
        sa.Column(
            "default_commission_fixed",
            sa.Numeric(12, 2),
            nullable=True,
        ),
    )
    op.create_check_constraint(
        "ck_tenant_settings_default_commission_fixed",
        "tenant_settings",
        "default_commission_fixed IS NULL OR default_commission_fixed >= 0",
    )

    for table in ("services", "inventory_items"):
        op.add_column(
            table,
            sa.Column("commission_fixed", sa.Numeric(12, 2), nullable=True),
        )
        op.create_check_constraint(
            f"ck_{table}_commission_fixed",
            table,
            "commission_fixed IS NULL OR commission_fixed >= 0",
        )

    op.drop_constraint(
        "ck_commission_rules_value",
        "commission_rules",
        type_="check",
    )
    op.add_column(
        "commission_rules",
        sa.Column("fixed", sa.Numeric(12, 2), nullable=True),
    )
    op.create_check_constraint(
        "ck_commission_rules_fixed",
        "commission_rules",
        "fixed IS NULL OR fixed >= 0",
    )
    op.create_check_constraint(
        "ck_commission_rules_value",
        "commission_rules",
        "percentage IS NOT NULL OR fixed IS NOT NULL",
    )

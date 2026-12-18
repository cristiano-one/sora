"""Preço de venda, tipo e SKU no estoque.

Revision ID: 0037_inventory_sale_price
Revises: 0036_client_preferences
Create Date: 2026-12-16

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0037_inventory_sale_price"
down_revision: str | None = "0036_client_preferences"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        "CREATE TYPE inventory_item_kind AS ENUM ('PRODUCT', 'SUPPLY')"
    )
    op.add_column(
        "inventory_items",
        sa.Column("sku", sa.String(length=64), nullable=True),
    )
    op.add_column(
        "inventory_items",
        sa.Column(
            "kind",
            postgresql.ENUM(
                "PRODUCT",
                "SUPPLY",
                name="inventory_item_kind",
                create_type=False,
            ),
            server_default=sa.text("'SUPPLY'"),
            nullable=False,
        ),
    )
    op.add_column(
        "inventory_items",
        sa.Column(
            "sale_price",
            sa.Numeric(precision=12, scale=2),
            server_default=sa.text("0"),
            nullable=False,
        ),
    )
    # Itens já cadastrados passam a ter preço de venda igual ao custo até o
    # gestor ajustar na tela de estoque.
    op.execute("UPDATE inventory_items SET sale_price = unit_cost")
    op.create_unique_constraint(
        "uq_inventory_items_tenant_id_sku",
        "inventory_items",
        ["tenant_id", "sku"],
    )
    op.create_check_constraint(
        "ck_inventory_items_sale_price",
        "inventory_items",
        "sale_price >= 0",
    )
    op.execute("ALTER TABLE inventory_items ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE inventory_items FORCE ROW LEVEL SECURITY")
    op.execute(
        "DO $$ BEGIN "
        "IF NOT EXISTS ("
        "SELECT 1 FROM pg_policies "
        "WHERE schemaname = 'public' "
        "AND tablename = 'inventory_items' "
        "AND policyname = 'inventory_items_tenant_isolation'"
        ") THEN "
        "CREATE POLICY inventory_items_tenant_isolation ON inventory_items "
        "USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid) "
        "WITH CHECK (tenant_id = NULLIF(current_setting("
        "'app.current_tenant_id', true), '')::uuid); "
        "END IF; END $$"
    )


def downgrade() -> None:
    op.drop_constraint(
        "ck_inventory_items_sale_price",
        "inventory_items",
        type_="check",
    )
    op.drop_constraint(
        "uq_inventory_items_tenant_id_sku",
        "inventory_items",
        type_="unique",
    )
    op.drop_column("inventory_items", "sale_price")
    op.drop_column("inventory_items", "kind")
    op.drop_column("inventory_items", "sku")
    op.execute("DROP TYPE inventory_item_kind")

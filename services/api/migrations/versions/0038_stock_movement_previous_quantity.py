"""Saldo anterior na movimentação de estoque para edição auditável.

Revision ID: 0038_stock_movement_previous_quantity
Revises: 0037_inventory_sale_price
Create Date: 2026-12-16

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0038_stock_prev_qty"
down_revision: str | None = "0037_inventory_sale_price"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "stock_movements",
        sa.Column(
            "previous_quantity",
            sa.Numeric(precision=12, scale=3),
            nullable=True,
        ),
    )
    op.execute("ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE stock_movements FORCE ROW LEVEL SECURITY")
    op.execute(
        "DO $$ BEGIN "
        "IF NOT EXISTS ("
        "SELECT 1 FROM pg_policies "
        "WHERE schemaname = 'public' "
        "AND tablename = 'stock_movements' "
        "AND policyname = 'stock_movements_tenant_isolation'"
        ") THEN "
        "CREATE POLICY stock_movements_tenant_isolation ON stock_movements "
        "USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid) "
        "WITH CHECK (tenant_id = NULLIF(current_setting("
        "'app.current_tenant_id', true), '')::uuid); "
        "END IF; END $$"
    )


def downgrade() -> None:
    op.drop_column("stock_movements", "previous_quantity")

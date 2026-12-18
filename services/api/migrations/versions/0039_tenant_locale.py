"""Idioma/locale configurável por clínica.

Revision ID: 0039_tenant_locale
Revises: 0038_stock_prev_qty
Create Date: 2026-12-16

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0039_tenant_locale"
down_revision: str | None = "0038_stock_prev_qty"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "tenant_settings",
        sa.Column(
            "locale",
            sa.String(length=10),
            server_default=sa.text("'pt-BR'"),
            nullable=False,
        ),
    )
    op.create_check_constraint(
        "ck_tenant_settings_locale",
        "tenant_settings",
        "locale IN ('pt-BR', 'en-US', 'es-ES')",
    )
    op.execute("ALTER TABLE tenant_settings ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE tenant_settings FORCE ROW LEVEL SECURITY")
    op.execute(
        "DO $$ BEGIN "
        "IF NOT EXISTS ("
        "SELECT 1 FROM pg_policies "
        "WHERE schemaname = 'public' "
        "AND tablename = 'tenant_settings' "
        "AND policyname = 'tenant_settings_tenant_isolation'"
        ") THEN "
        "CREATE POLICY tenant_settings_tenant_isolation ON tenant_settings "
        "USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid) "
        "WITH CHECK (tenant_id = NULLIF(current_setting("
        "'app.current_tenant_id', true), '')::uuid); "
        "END IF; END $$"
    )


def downgrade() -> None:
    op.drop_constraint(
        "ck_tenant_settings_locale",
        "tenant_settings",
        type_="check",
    )
    op.drop_column("tenant_settings", "locale")

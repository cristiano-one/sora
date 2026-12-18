"""Preferências LGPD de contato e pausa das automações no cliente.

Revision ID: 0036_client_preferences
Revises: 0035_ai_fallback_model
Create Date: 2026-12-16

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0036_client_preferences"
down_revision: str | None = "0035_ai_fallback_model"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "clients",
        sa.Column(
            "whatsapp_opt_in",
            sa.Boolean(),
            server_default=sa.text("true"),
            nullable=False,
        ),
    )
    op.add_column(
        "clients",
        sa.Column(
            "automation_paused",
            sa.Boolean(),
            server_default=sa.text("false"),
            nullable=False,
        ),
    )
    # A tabela já possui RLS/policy desde 0006; reafirmamos FORCE para garantir
    # que a migration preserve o isolamento multi-tenant em qualquer ambiente.
    op.execute("ALTER TABLE clients ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE clients FORCE ROW LEVEL SECURITY")
    op.execute(
        "DO $$ BEGIN "
        "IF NOT EXISTS ("
        "SELECT 1 FROM pg_policies "
        "WHERE schemaname = 'public' "
        "AND tablename = 'clients' "
        "AND policyname = 'clients_tenant_isolation'"
        ") THEN "
        "CREATE POLICY clients_tenant_isolation ON clients "
        "USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid) "
        "WITH CHECK (tenant_id = NULLIF(current_setting("
        "'app.current_tenant_id', true), '')::uuid); "
        "END IF; END $$"
    )


def downgrade() -> None:
    op.drop_column("clients", "automation_paused")
    op.drop_column("clients", "whatsapp_opt_in")

"""Modo de homologação WhatsApp: conexão manual com número de teste Meta.

Revision ID: 0041_whatsapp_test_connection
Revises: 0040_partner_payout_finance
Create Date: 2026-12-17

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0041_whatsapp_test_connection"
down_revision: str | None = "0040_partner_payout_finance"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "tenant_whatsapp_accounts",
        sa.Column(
            "is_test_connection",
            sa.Boolean(),
            server_default=sa.text("false"),
            nullable=False,
        ),
    )


def downgrade() -> None:
    op.drop_column("tenant_whatsapp_accounts", "is_test_connection")

"""Nome do cliente por agendamento (preserva histórico/cadastro canônico).

Revision ID: 0043_appointment_client_name
Revises: 0042_checkin_reminder_automation
Create Date: 2026-12-17

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0043_appointment_client_name"
down_revision: str | None = "0042_checkin_reminder_automation"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "appointments",
        sa.Column("client_name", sa.String(length=255), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("appointments", "client_name")

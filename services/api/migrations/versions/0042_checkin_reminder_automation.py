"""Lembrete automático de check-in (link público 1h antes).

Revision ID: 0042_checkin_reminder_automation
Revises: 0041_whatsapp_test_connection
Create Date: 2026-12-17

"""

from collections.abc import Sequence

from alembic import op

revision: str = "0042_checkin_reminder_automation"
down_revision: str | None = "0041_whatsapp_test_connection"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_OLD_TRIGGERS = (
    "'BOOKING_CONFIRMATION', 'REMINDER_24H', 'REMINDER_2H', "
    "'POST_SERVICE', 'WINBACK_60D', 'BIRTHDAY'"
)


def upgrade() -> None:
    op.execute(
        "ALTER TYPE automation_trigger ADD VALUE IF NOT EXISTS "
        "'CHECKIN_REMINDER'"
    )


def downgrade() -> None:
    # Remove as réguas (e execuções em cascata) do novo gatilho antes de
    # restaurar o enum antigo.
    op.execute(
        "DELETE FROM automation_rules WHERE trigger = 'CHECKIN_REMINDER'"
    )
    op.execute(
        "CREATE TYPE automation_trigger_old AS ENUM (" + _OLD_TRIGGERS + ")"
    )
    op.execute(
        "ALTER TABLE automation_rules ALTER COLUMN trigger TYPE "
        "automation_trigger_old USING trigger::text::automation_trigger_old"
    )
    op.execute("DROP TYPE automation_trigger")
    op.execute("ALTER TYPE automation_trigger_old RENAME TO automation_trigger")

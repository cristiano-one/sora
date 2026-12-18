"""Repasse de parceiros/MEI: categoria financeira, verba e índices operacionais.

Revision ID: 0040_partner_payout_finance
Revises: 0039_tenant_locale
Create Date: 2026-12-16

"""

from collections.abc import Sequence

from alembic import op

revision: str = "0040_partner_payout_finance"
down_revision: str | None = "0039_tenant_locale"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_OLD_PAYROLL_KINDS = (
    "'SALARY', 'ADVANCE', 'PRO_LABORE', 'COMMISSION_PAYOUT'"
)
_NEW_PAYROLL_KINDS = (
    "'SALARY', 'ADVANCE', 'PRO_LABORE', 'COMMISSION_PAYOUT', "
    "'PARTNER_PAYOUT'"
)

_OLD_CATEGORIES = (
    "'SERVICE', 'PACKAGE', 'SUBSCRIPTION', 'PRODUCT', 'OTHER_INCOME', "
    "'TAX', 'CARD_FEE', 'SUPPLIES', 'COMMISSION', 'RENT', 'UTILITY', "
    "'MARKETING', 'PAYROLL', 'OTHER_EXPENSE'"
)

_INDEXES: tuple[tuple[str, str, list[str]], ...] = (
    (
        "ix_payroll_entries_tenant_competence_created",
        "payroll_entries",
        ["tenant_id", "competence_date", "created_at"],
    ),
    (
        "ix_payroll_entries_tenant_user_kind_competence",
        "payroll_entries",
        ["tenant_id", "user_id", "kind", "competence_date"],
    ),
    (
        "ix_financial_entries_tenant_status_cash_date",
        "financial_entries",
        ["tenant_id", "status", "cash_date"],
    ),
    (
        "ix_financial_entries_tenant_competence_created",
        "financial_entries",
        ["tenant_id", "competence_date", "created_at"],
    ),
    (
        "ix_financial_entries_tenant_status_competence_category",
        "financial_entries",
        ["tenant_id", "status", "competence_date", "category"],
    ),
    (
        "ix_appointments_tenant_status_starts_at",
        "appointments",
        ["tenant_id", "status", "starts_at"],
    ),
    (
        "ix_sales_tenant_status_closed_at",
        "sales",
        ["tenant_id", "status", "closed_at"],
    ),
)


def upgrade() -> None:
    op.execute(
        "ALTER TYPE financial_category ADD VALUE IF NOT EXISTS "
        "'PARTNER_PAYOUT'"
    )

    op.drop_constraint(
        "ck_payroll_entries_kind",
        "payroll_entries",
        type_="check",
    )
    op.create_check_constraint(
        "ck_payroll_entries_kind",
        "payroll_entries",
        "kind IN (" + _NEW_PAYROLL_KINDS + ")",
    )

    for name, table, columns in _INDEXES:
        op.create_index(name, table, columns)


def downgrade() -> None:
    for name, table, _columns in reversed(_INDEXES):
        op.drop_index(name, table_name=table)

    # PARTNER_PAYOUT não existe no enum antigo: Preserva o histórico
    # mapeando a verba para PRO_LABORE antes de restaurar o CHECK antigo.
    op.execute(
        "UPDATE payroll_entries SET kind = 'PRO_LABORE' "
        "WHERE kind = 'PARTNER_PAYOUT'"
    )
    op.drop_constraint(
        "ck_payroll_entries_kind",
        "payroll_entries",
        type_="check",
    )
    op.create_check_constraint(
        "ck_payroll_entries_kind",
        "payroll_entries",
        "kind IN (" + _OLD_PAYROLL_KINDS + ")",
    )

    # Categoria de repasse vira despesa de folha no enum antigo.
    op.execute(
        "UPDATE financial_entries SET category = 'PAYROLL' "
        "WHERE category = 'PARTNER_PAYOUT'"
    )
    op.execute(
        "CREATE TYPE financial_category_old AS ENUM ("
        + _OLD_CATEGORIES
        + ")"
    )
    op.execute(
        "ALTER TABLE financial_entries ALTER COLUMN category TYPE "
        "financial_category_old USING category::text::financial_category_old"
    )
    op.execute("DROP TYPE financial_category")
    op.execute(
        "ALTER TYPE financial_category_old RENAME TO financial_category"
    )

"""Regras de comissão por serviço/produto e profissional.

Revision ID: 0032_commissions
Revises: 0031_inventory_document_fields
Create Date: 2026-11-29

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0032_commissions"
down_revision: str | None = "0031_inventory_document_fields"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        "CREATE TYPE commission_target_type AS ENUM ('SERVICE', 'PRODUCT')"
    )

    op.create_table(
        "commission_rules",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column(
            "tenant_id",
            postgresql.UUID(as_uuid=True),
            nullable=False,
        ),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            nullable=False,
        ),
        sa.Column(
            "target_type",
            postgresql.ENUM(
                "SERVICE",
                "PRODUCT",
                name="commission_target_type",
                create_type=False,
            ),
            nullable=False,
        ),
        sa.Column(
            "service_id",
            postgresql.UUID(as_uuid=True),
            nullable=True,
        ),
        sa.Column(
            "inventory_item_id",
            postgresql.UUID(as_uuid=True),
            nullable=True,
        ),
        sa.Column("percentage", sa.Numeric(5, 2), nullable=True),
        sa.Column("fixed", sa.Numeric(12, 2), nullable=True),
        sa.Column(
            "base",
            postgresql.ENUM(
                "GROSS",
                "NET",
                name="commission_base",
                create_type=False,
            ),
            server_default=sa.text("'GROSS'"),
            nullable=False,
        ),
        sa.Column(
            "is_active",
            sa.Boolean(),
            server_default=sa.text("true"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "(target_type = 'SERVICE' AND service_id IS NOT NULL "
            "AND inventory_item_id IS NULL) OR "
            "(target_type = 'PRODUCT' AND inventory_item_id IS NOT NULL "
            "AND service_id IS NULL)",
            name="ck_commission_rules_target",
        ),
        sa.CheckConstraint(
            "percentage IS NULL OR (percentage >= 0 AND percentage <= 100)",
            name="ck_commission_rules_percentage",
        ),
        sa.CheckConstraint(
            "fixed IS NULL OR fixed >= 0",
            name="ck_commission_rules_fixed",
        ),
        sa.CheckConstraint(
            "percentage IS NOT NULL OR fixed IS NOT NULL",
            name="ck_commission_rules_value",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id"],
            ["tenants.id"],
            name="fk_commission_rules_tenant_id_tenants",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name="fk_commission_rules_user_id_users",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["service_id"],
            ["services.id"],
            name="fk_commission_rules_service_id_services",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["inventory_item_id"],
            ["inventory_items.id"],
            name="fk_commission_rules_inventory_item_id_inventory_items",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_commission_rules"),
        sa.UniqueConstraint(
            "tenant_id",
            "user_id",
            "service_id",
            name="uq_commission_rules_service",
        ),
        sa.UniqueConstraint(
            "tenant_id",
            "user_id",
            "inventory_item_id",
            name="uq_commission_rules_product",
        ),
    )
    op.create_index(
        "ix_commission_rules_tenant_id",
        "commission_rules",
        ["tenant_id"],
    )
    op.create_index(
        "ix_commission_rules_user_id",
        "commission_rules",
        ["user_id"],
    )
    op.create_index(
        "ix_commission_rules_service_id",
        "commission_rules",
        ["service_id"],
    )
    op.create_index(
        "ix_commission_rules_inventory_item_id",
        "commission_rules",
        ["inventory_item_id"],
    )

    op.execute("ALTER TABLE commission_rules ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE commission_rules FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY commission_rules_tenant_isolation "
        "ON commission_rules "
        "USING (tenant_id = "
        "NULLIF(current_setting('app.current_tenant_id', true), '')::uuid) "
        "WITH CHECK (tenant_id = "
        "NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)"
    )

    op.add_column(
        "tenant_settings",
        sa.Column(
            "default_commission_percentage",
            sa.Numeric(5, 2),
            nullable=True,
        ),
    )
    op.add_column(
        "tenant_settings",
        sa.Column(
            "default_commission_fixed",
            sa.Numeric(12, 2),
            nullable=True,
        ),
    )
    op.add_column(
        "tenant_settings",
        sa.Column(
            "default_commission_base",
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
        "ck_tenant_settings_default_commission_percentage",
        "tenant_settings",
        "default_commission_percentage IS NULL OR "
        "(default_commission_percentage >= 0 "
        "AND default_commission_percentage <= 100)",
    )
    op.create_check_constraint(
        "ck_tenant_settings_default_commission_fixed",
        "tenant_settings",
        "default_commission_fixed IS NULL OR default_commission_fixed >= 0",
    )

    op.add_column(
        "appointments",
        sa.Column("commission_amount", sa.Numeric(12, 2), nullable=True),
    )
    op.add_column(
        "appointments",
        sa.Column(
            "commission_rule_id",
            postgresql.UUID(as_uuid=True),
            nullable=True,
        ),
    )
    op.create_foreign_key(
        "fk_appointments_commission_rule_id_commission_rules",
        "appointments",
        "commission_rules",
        ["commission_rule_id"],
        ["id"],
        ondelete="SET NULL",
    )

    op.add_column(
        "sale_items",
        sa.Column("commission_amount", sa.Numeric(12, 2), nullable=True),
    )
    op.add_column(
        "sale_items",
        sa.Column(
            "commission_rule_id",
            postgresql.UUID(as_uuid=True),
            nullable=True,
        ),
    )
    op.create_foreign_key(
        "fk_sale_items_commission_rule_id_commission_rules",
        "sale_items",
        "commission_rules",
        ["commission_rule_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint(
        "fk_sale_items_commission_rule_id_commission_rules",
        "sale_items",
        type_="foreignkey",
    )
    op.drop_column("sale_items", "commission_rule_id")
    op.drop_column("sale_items", "commission_amount")

    op.drop_constraint(
        "fk_appointments_commission_rule_id_commission_rules",
        "appointments",
        type_="foreignkey",
    )
    op.drop_column("appointments", "commission_rule_id")
    op.drop_column("appointments", "commission_amount")

    op.drop_constraint(
        "ck_tenant_settings_default_commission_fixed",
        "tenant_settings",
        type_="check",
    )
    op.drop_constraint(
        "ck_tenant_settings_default_commission_percentage",
        "tenant_settings",
        type_="check",
    )
    op.drop_column("tenant_settings", "default_commission_base")
    op.drop_column("tenant_settings", "default_commission_fixed")
    op.drop_column("tenant_settings", "default_commission_percentage")

    op.drop_table("commission_rules")
    op.execute("DROP TYPE commission_target_type")

"""Regras de folha, adiantamentos, pró-labore e repasse de parceiros."""

import csv
import io
from datetime import UTC, date, datetime
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.schemas.finance import CommissionItemResponse
from app.api.schemas.payroll import (
    PartnerPayoutResponse,
    PartnerStatementPartnerResponse,
    PartnerStatementResponse,
    PartnerSummaryResponse,
    PayrollEntryCreateRequest,
    PayrollEntryUpdateRequest,
)
from app.models import (
    EmploymentType,
    FinancialAccount,
    FinancialCategory,
    FinancialEntry,
    FinancialEntryStatus,
    FinancialEntryType,
    PayrollEntry,
    PayrollKind,
    User,
)
from app.modules.finance.service import commission_items

ZERO = Decimal("0.00")
CENT = Decimal("0.01")

PARTNER_EMPLOYMENT_TYPES = (
    EmploymentType.PARTNER,
    EmploymentType.MEI,
)

PARTNER_PAYOUT_DESCRIPTION_PREFIX = "Repasse parceiro"
PAYROLL_DESCRIPTION_PREFIX = "Folha"

# Vínculo trabalhista/fiscal -> verbas permitidas. Regra centralizada para
# criação e atualização de lançamentos de folha/repasse.
ALLOWED_PAYROLL_KINDS: dict[EmploymentType, frozenset[PayrollKind]] = {
    EmploymentType.EMPLOYEE: frozenset(
        {
            PayrollKind.SALARY,
            PayrollKind.ADVANCE,
            PayrollKind.PRO_LABORE,
            PayrollKind.COMMISSION_PAYOUT,
        }
    ),
    EmploymentType.PARTNER: frozenset(
        {
            PayrollKind.PRO_LABORE,
            PayrollKind.PARTNER_PAYOUT,
        }
    ),
    EmploymentType.MEI: frozenset({PayrollKind.PARTNER_PAYOUT}),
}


class PayrollNotFoundError(Exception):
    """Verba de folha inexistente."""


class PartnerNotFoundError(Exception):
    """Parceiro/usuário inexistente no tenant atual."""


class PayrollValidationError(Exception):
    """Dados de folha inválidos."""


def validate_payroll_kind(
    employment_type: EmploymentType,
    kind: PayrollKind,
) -> None:
    """Garante que a verba é compatível com o vínculo do profissional."""
    allowed = ALLOWED_PAYROLL_KINDS.get(employment_type, frozenset())
    if kind not in allowed:
        allowed_text = ", ".join(sorted(item.value for item in allowed))
        raise PayrollValidationError(
            f"Verba {kind.value} não permitida para vínculo "
            f"{employment_type.value}. Permitidas: {allowed_text}"
        )


def _financial_category_for_kind(kind: str) -> FinancialCategory:
    if kind == PayrollKind.PARTNER_PAYOUT.value:
        return FinancialCategory.PARTNER_PAYOUT
    return FinancialCategory.PAYROLL


def _financial_description_for_kind(kind: str, description: str) -> str:
    prefix = (
        PARTNER_PAYOUT_DESCRIPTION_PREFIX
        if kind == PayrollKind.PARTNER_PAYOUT.value
        else PAYROLL_DESCRIPTION_PREFIX
    )
    return f"{prefix}: {description}"


def _csv_safe(value: str) -> str:
    """Evita injeção de fórmula ao abrir o CSV no Excel/Sheets."""
    if value and value[0] in ("=", "+", "-", "@"):
        return f"'{value}"
    return value


async def list_payroll(
    session: AsyncSession,
    *,
    from_date: date,
    to_date: date,
    user_id: UUID | None = None,
    settlement: str | None = None,
) -> list[tuple[PayrollEntry, str]]:
    query = (
        select(PayrollEntry, User.full_name)
        .join(User, User.id == PayrollEntry.user_id)
        .where(
            PayrollEntry.competence_date >= from_date,
            PayrollEntry.competence_date <= to_date,
        )
        .order_by(
            PayrollEntry.competence_date.desc(),
            PayrollEntry.created_at.desc(),
        )
    )
    if user_id is not None:
        query = query.where(PayrollEntry.user_id == user_id)
    if settlement is not None:
        if settlement == "PARTNER":
            query = query.where(
                PayrollEntry.kind == PayrollKind.PARTNER_PAYOUT.value
            )
        elif settlement == "PAYROLL":
            query = query.where(
                PayrollEntry.kind != PayrollKind.PARTNER_PAYOUT.value
            )
        else:
            raise PayrollValidationError("Filtro de repasse inválido")
    rows = (await session.execute(query)).all()
    return [(entry, name) for entry, name in rows]


async def get_payroll_entry(
    session: AsyncSession,
    entry_id: UUID,
) -> PayrollEntry:
    entry = await session.get(PayrollEntry, entry_id)
    if entry is None:
        raise PayrollNotFoundError
    return entry


async def _get_account(
    session: AsyncSession,
    account_id: UUID,
) -> FinancialAccount:
    account = await session.get(FinancialAccount, account_id)
    if account is None:
        raise PayrollValidationError("Conta financeira não encontrada")
    return account


async def _get_user(session: AsyncSession, user_id: UUID) -> User:
    user = await session.get(User, user_id)
    if user is None:
        raise PayrollValidationError("Usuário não encontrado")
    return user


async def _sync_financial_entry(
    session: AsyncSession,
    *,
    entry: PayrollEntry,
    actor_id: UUID,
    account_id: UUID | None,
) -> None:
    linked: FinancialEntry | None = None
    if entry.financial_entry_id is not None:
        linked = await session.get(FinancialEntry, entry.financial_entry_id)

    if entry.status == FinancialEntryStatus.PENDING:
        if linked is not None:
            await session.delete(linked)
            entry.financial_entry_id = None
        return

    if entry.cash_date is None:
        raise PayrollValidationError("cash_date é obrigatório para folha paga")
    target_account_id = account_id or (linked.account_id if linked else None)
    if target_account_id is None:
        raise PayrollValidationError("account_id é obrigatório para folha paga")
    await _get_account(session, target_account_id)

    category = _financial_category_for_kind(entry.kind)
    description = _financial_description_for_kind(entry.kind, entry.description)
    amount = Decimal(entry.amount).quantize(CENT)

    if linked is None:
        linked = FinancialEntry(
            id=uuid4(),
            tenant_id=entry.tenant_id,
            account_id=target_account_id,
            type=FinancialEntryType.EXPENSE,
            category=category,
            description=description,
            amount=amount,
            competence_date=entry.competence_date,
            cash_date=entry.cash_date,
            status=FinancialEntryStatus.PAID,
            created_by=actor_id,
        )
        session.add(linked)
        await session.flush()
        entry.financial_entry_id = linked.id
        return

    linked.account_id = target_account_id
    linked.category = category
    linked.description = description
    linked.amount = amount
    linked.competence_date = entry.competence_date
    linked.cash_date = entry.cash_date
    linked.status = FinancialEntryStatus.PAID


async def create_payroll_entry(
    session: AsyncSession,
    *,
    tenant_id: UUID,
    actor_id: UUID,
    body: PayrollEntryCreateRequest,
) -> PayrollEntry:
    user = await _get_user(session, body.user_id)
    employment_type = EmploymentType(user.employment_type)
    validate_payroll_kind(employment_type, body.kind)
    entry = PayrollEntry(
        id=uuid4(),
        tenant_id=tenant_id,
        user_id=body.user_id,
        kind=body.kind.value,
        description=body.description.strip(),
        amount=body.amount,
        competence_date=body.competence_date,
        status=body.status,
        cash_date=body.cash_date,
    )
    session.add(entry)
    await _sync_financial_entry(
        session,
        entry=entry,
        actor_id=actor_id,
        account_id=body.account_id,
    )
    await session.commit()
    return entry


async def update_payroll_entry(
    session: AsyncSession,
    *,
    entry: PayrollEntry,
    actor_id: UUID,
    body: PayrollEntryUpdateRequest,
) -> PayrollEntry:
    changes = body.model_dump(exclude_unset=True)
    user = await _get_user(session, entry.user_id)
    new_kind = PayrollKind(
        changes["kind"]
        if changes.get("kind") is not None
        else entry.kind
    )
    validate_payroll_kind(EmploymentType(user.employment_type), new_kind)
    for field in ("kind", "description", "amount", "competence_date", "status"):
        if field not in changes or changes[field] is None:
            continue
        value = changes[field]
        if field == "kind":
            value = value.value
        if field == "description":
            value = str(value).strip()
        setattr(entry, field, value)
    if "cash_date" in changes:
        entry.cash_date = changes["cash_date"]
    await _sync_financial_entry(
        session,
        entry=entry,
        actor_id=actor_id,
        account_id=changes.get("account_id"),
    )
    await session.commit()
    return entry


async def delete_payroll_entry(
    session: AsyncSession,
    *,
    entry: PayrollEntry,
) -> None:
    if entry.financial_entry_id is not None:
        linked = await session.get(FinancialEntry, entry.financial_entry_id)
        if linked is not None:
            await session.delete(linked)
    await session.delete(entry)
    await session.commit()


def total_amount(entries: list[PayrollEntry]) -> Decimal:
    return sum((entry.amount for entry in entries), Decimal("0.00"))


async def _payout_totals_by_user(
    session: AsyncSession,
    *,
    user_ids: list[UUID],
    from_date: date,
    to_date: date,
) -> dict[UUID, tuple[Decimal, Decimal]]:
    """Agrega repasses pagos/pendentes por usuário em uma única query."""
    if not user_ids:
        return {}
    rows = (
        await session.execute(
            select(
                PayrollEntry.user_id,
                PayrollEntry.status,
                func.coalesce(func.sum(PayrollEntry.amount), 0),
            )
            .where(
                PayrollEntry.kind == PayrollKind.PARTNER_PAYOUT.value,
                PayrollEntry.competence_date >= from_date,
                PayrollEntry.competence_date <= to_date,
                PayrollEntry.user_id.in_(user_ids),
            )
            .group_by(PayrollEntry.user_id, PayrollEntry.status)
        )
    ).all()
    totals: dict[UUID, list[Decimal]] = {}
    for user_id, status, total in rows:
        bucket = totals.setdefault(user_id, [ZERO, ZERO])
        amount = Decimal(total or 0).quantize(CENT)
        if status == FinancialEntryStatus.PAID:
            bucket[0] += amount
        elif status == FinancialEntryStatus.PENDING:
            bucket[1] += amount
    return {
        user_id: (values[0].quantize(CENT), values[1].quantize(CENT))
        for user_id, values in totals.items()
    }


def _partner_metrics(
    item: CommissionItemResponse | None,
) -> tuple[int, int, Decimal, Decimal]:
    """Extrai métricas de comissão de um item ou retorna zeros."""
    if item is None:
        return 0, 0, ZERO, ZERO
    return (
        item.completed_appointments,
        item.completed_sales,
        Decimal(item.gross_revenue).quantize(CENT),
        Decimal(item.commission_amount).quantize(CENT),
    )


async def list_partners_summary(
    session: AsyncSession,
    *,
    from_date: date,
    to_date: date,
) -> list[PartnerSummaryResponse]:
    """Resumo de comissões e repasses de todos os parceiros/MEI do tenant."""
    partners = list(
        (
            await session.scalars(
                select(User)
                .where(User.employment_type.in_(PARTNER_EMPLOYMENT_TYPES))
                .order_by(User.full_name)
            )
        ).all()
    )
    if not partners:
        return []

    commission_rows = await commission_items(
        session,
        from_date=from_date,
        to_date=to_date,
    )
    commissions_by_user = {
        item.collaborator_id: item for item in commission_rows
    }
    payout_totals = await _payout_totals_by_user(
        session,
        user_ids=[partner.id for partner in partners],
        from_date=from_date,
        to_date=to_date,
    )

    summaries: list[PartnerSummaryResponse] = []
    for partner in partners:
        completed_appointments, completed_sales, gross_revenue, accrued = (
            _partner_metrics(commissions_by_user.get(partner.id))
        )
        paid, pending = payout_totals.get(partner.id, (ZERO, ZERO))
        summaries.append(
            PartnerSummaryResponse(
                user_id=partner.id,
                full_name=partner.full_name,
                employment_type=EmploymentType(partner.employment_type),
                commission_percentage=partner.commission_percentage,
                commission_base=partner.commission_base,
                completed_appointments=completed_appointments,
                completed_sales=completed_sales,
                gross_revenue=gross_revenue,
                commission_accrued=accrued,
                payouts_paid=paid,
                payouts_pending=pending,
                balance=(accrued - paid).quantize(CENT),
            )
        )
    return summaries


async def _get_partner(session: AsyncSession, user_id: UUID) -> User:
    user = await session.get(User, user_id)
    if user is None:
        raise PartnerNotFoundError
    if EmploymentType(user.employment_type) not in PARTNER_EMPLOYMENT_TYPES:
        raise PayrollValidationError(
            "Extrato de repasse disponível apenas para parceiros/MEI"
        )
    return user


async def get_partner_statement(
    session: AsyncSession,
    *,
    user_id: UUID,
    from_date: date,
    to_date: date,
) -> PartnerStatementResponse:
    partner = await _get_partner(session, user_id)
    commission_rows = await commission_items(
        session,
        from_date=from_date,
        to_date=to_date,
        collaborator_id=user_id,
    )
    item = commission_rows[0] if commission_rows else None
    completed_appointments, completed_sales, gross_revenue, accrued = (
        _partner_metrics(item)
    )

    entries = list(
        (
            await session.scalars(
                select(PayrollEntry)
                .where(
                    PayrollEntry.user_id == user_id,
                    PayrollEntry.kind == PayrollKind.PARTNER_PAYOUT.value,
                    PayrollEntry.competence_date >= from_date,
                    PayrollEntry.competence_date <= to_date,
                )
                .order_by(
                    PayrollEntry.competence_date.desc(),
                    PayrollEntry.created_at.desc(),
                )
            )
        ).all()
    )
    paid = sum(
        (
            Decimal(entry.amount)
            for entry in entries
            if entry.status == FinancialEntryStatus.PAID
        ),
        ZERO,
    ).quantize(CENT)
    pending = sum(
        (
            Decimal(entry.amount)
            for entry in entries
            if entry.status == FinancialEntryStatus.PENDING
        ),
        ZERO,
    ).quantize(CENT)

    return PartnerStatementResponse(
        partner=PartnerStatementPartnerResponse(
            id=partner.id,
            full_name=partner.full_name,
            employment_type=EmploymentType(partner.employment_type),
            commission_percentage=partner.commission_percentage,
            commission_base=partner.commission_base,
        ),
        from_date=from_date,
        to_date=to_date,
        completed_appointments=completed_appointments,
        completed_sales=completed_sales,
        gross_revenue=gross_revenue,
        commission_accrued=accrued,
        payouts_paid=paid,
        payouts_pending=pending,
        balance=(accrued - paid).quantize(CENT),
        payouts=[
            PartnerPayoutResponse(
                id=entry.id,
                description=entry.description,
                amount=Decimal(entry.amount).quantize(CENT),
                competence_date=entry.competence_date,
                cash_date=entry.cash_date,
                status=entry.status,
                financial_entry_id=entry.financial_entry_id,
            )
            for entry in entries
        ],
        generated_at=datetime.now(UTC),
    )


def partner_statement_csv(statement: PartnerStatementResponse) -> str:
    """Monta o CSV do extrato de repasse com escape contra injeção."""
    partner = statement.partner
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(
        [
            "relatorio",
            "extrato_repasse_parceiro",
        ]
    )
    writer.writerow(["user_id", str(partner.id)])
    writer.writerow(["nome", _csv_safe(partner.full_name)])
    writer.writerow(["vinculo", partner.employment_type.value])
    writer.writerow(
        [
            "percentual_comissao",
            (
                f"{partner.commission_percentage:.2f}"
                if partner.commission_percentage is not None
                else ""
            ),
        ]
    )
    writer.writerow(["base_comissao", partner.commission_base.value])
    writer.writerow(["periodo_inicio", statement.from_date.isoformat()])
    writer.writerow(["periodo_fim", statement.to_date.isoformat()])
    writer.writerow(
        [
            "gerado_em",
            statement.generated_at.isoformat(),
        ]
    )
    writer.writerow([])
    writer.writerow(["resumo", "valor"])
    writer.writerow(
        [
            "atendimentos_concluidos",
            str(statement.completed_appointments),
        ]
    )
    writer.writerow(["vendas_concluidas", str(statement.completed_sales)])
    writer.writerow(["faturamento_bruto", f"{statement.gross_revenue:.2f}"])
    writer.writerow(
        ["comissao_apurada", f"{statement.commission_accrued:.2f}"]
    )
    writer.writerow(["repasses_pagos", f"{statement.payouts_paid:.2f}"])
    writer.writerow(
        ["repasses_pendentes", f"{statement.payouts_pending:.2f}"]
    )
    writer.writerow(["saldo", f"{statement.balance:.2f}"])
    writer.writerow([])
    writer.writerow(
        [
            "repasse_id",
            "descricao",
            "valor",
            "competencia",
            "caixa",
            "status",
            "financial_entry_id",
        ]
    )
    for payout in statement.payouts:
        writer.writerow(
            [
                str(payout.id),
                _csv_safe(payout.description),
                f"{payout.amount:.2f}",
                payout.competence_date.isoformat(),
                payout.cash_date.isoformat() if payout.cash_date else "",
                payout.status.value,
                (
                    str(payout.financial_entry_id)
                    if payout.financial_entry_id is not None
                    else ""
                ),
            ]
        )
    return buffer.getvalue()

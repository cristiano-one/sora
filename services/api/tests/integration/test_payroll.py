"""Folha: verbas, repasse de parceiros/MEI, integração financeira e isolamento."""

from datetime import datetime, time, timedelta
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from app.db.session import create_engine, create_session_factory
from app.models import AuditLog, UserRole
from sqlalchemy import select

pytestmark = [pytest.mark.security, pytest.mark.integration]

TZ = ZoneInfo("America/Sao_Paulo")
TODAY = datetime.now(TZ).date()
APPT_DAY = TODAY + timedelta(days=1)
LOGIN = "/api/v1/auth/login"
PAYROLL = "/api/v1/payroll"
PARTNERS = "/api/v1/payroll/partners"
ACCOUNTS = "/api/v1/finance/accounts"
ENTRIES = "/api/v1/finance/entries"
CASH_FLOW = "/api/v1/finance/cash-flow"
DRE = "/api/v1/finance/dre"
SERVICES = "/api/v1/services"
CLIENTS = "/api/v1/clients"
APPOINTMENTS = "/api/v1/appointments"
USERS = "/api/v1/users"


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _at(hour: int = 10) -> datetime:
    return datetime.combine(APPT_DAY, time(hour), tzinfo=TZ)


async def _login(auth_client, user) -> str:
    response = await auth_client.post(
        LOGIN,
        json={
            "tenant_slug": user.tenant_slug,
            "email": user.email,
            "password": user.password,
        },
    )
    assert response.status_code == 200, response.text
    return response.json()["access_token"]


async def _account(auth_client, token: str) -> dict:
    response = await auth_client.post(
        ACCOUNTS,
        headers=_auth(token),
        json={
            "name": f"Caixa Folha {uuid4().hex[:5]}",
            "type": "CASH",
            "initial_balance": "5000.00",
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _create_user(
    auth_client,
    token: str,
    *,
    employment_type: str,
    full_name: str | None = None,
    commission_percentage: str = "30.00",
    commission_base: str = "GROSS",
) -> dict:
    suffix = uuid4().hex[:6]
    response = await auth_client.post(
        USERS,
        headers=_auth(token),
        json={
            "full_name": full_name or f"Usuario {employment_type} {suffix}",
            "email": f"usuario-{suffix}@example.com",
            "password": "senha-forte-123",
            "role": "COLLABORATOR",
            "employment_type": employment_type,
            "commission_percentage": commission_percentage,
            "commission_base": commission_base,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _payroll(
    auth_client,
    token: str,
    *,
    user_id: object,
    kind: str,
    amount: str,
    description: str = "Verba teste",
    status: str = "PENDING",
    cash_date: object | None = None,
    account_id: object | None = None,
    competence_date: object = TODAY,
):
    payload: dict[str, object] = {
        "user_id": str(user_id),
        "kind": kind,
        "description": description,
        "amount": amount,
        "competence_date": competence_date.isoformat(),
        "status": status,
    }
    if cash_date is not None:
        payload["cash_date"] = cash_date.isoformat()
    if account_id is not None:
        payload["account_id"] = str(account_id)
    return await auth_client.post(
        PAYROLL,
        headers=_auth(token),
        json=payload,
    )


async def _audit_logs(
    database_urls,
    tenant_id,
    actions: list[str],
) -> list[AuditLog]:
    engine = create_engine(database_urls["owner"])
    factory = create_session_factory(engine)
    async with factory() as session:
        rows = (
            await session.scalars(
                select(AuditLog)
                .where(
                    AuditLog.tenant_id == tenant_id,
                    AuditLog.action.in_(actions),
                )
                .order_by(AuditLog.created_at)
            )
        ).all()
    await engine.dispose()
    return list(rows)


async def test_payroll_paid_creates_and_syncs_financial_entry(
    auth_client,
    tenant_users,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, owner)
    account = await _account(auth_client, token)

    advance = await _payroll(
        auth_client,
        token,
        user_id=collaborator.user_id,
        kind="ADVANCE",
        amount="500.00",
        description="Adiantamento quinzenal",
    )
    assert advance.status_code == 201, advance.text
    assert advance.json()["status"] == "PENDING"
    assert advance.json()["financial_entry_id"] is None

    salary = await _payroll(
        auth_client,
        token,
        user_id=collaborator.user_id,
        kind="SALARY",
        amount="1000.00",
        description="Salário do mês",
        status="PAID",
        cash_date=TODAY,
        account_id=account["id"],
    )
    assert salary.status_code == 201, salary.text
    salary_data = salary.json()
    assert salary_data["financial_entry_id"] is not None

    entries = await auth_client.get(
        ENTRIES,
        headers=_auth(token),
        params={
            "from_date": TODAY.isoformat(),
            "to_date": TODAY.isoformat(),
        },
    )
    assert entries.status_code == 200
    payroll_entries = [
        item for item in entries.json() if item["category"] == "PAYROLL"
    ]
    assert len(payroll_entries) == 1
    assert payroll_entries[0]["amount"] == "1000.00"
    assert payroll_entries[0]["status"] == "PAID"
    assert payroll_entries[0]["description"].startswith("Folha:")

    cash = await auth_client.get(
        CASH_FLOW,
        headers=_auth(token),
        params={
            "from_date": TODAY.isoformat(),
            "to_date": TODAY.isoformat(),
        },
    )
    assert cash.status_code == 200
    assert cash.json()["outflows"] == "1000.00"

    updated = await auth_client.patch(
        f"{PAYROLL}/{salary_data['id']}",
        headers=_auth(token),
        json={"amount": "1200.00"},
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["amount"] == "1200.00"

    reverted = await auth_client.patch(
        f"{PAYROLL}/{salary_data['id']}",
        headers=_auth(token),
        json={"status": "PENDING"},
    )
    assert reverted.status_code == 200, reverted.text
    assert reverted.json()["financial_entry_id"] is None

    entries_after = await auth_client.get(
        ENTRIES,
        headers=_auth(token),
        params={
            "from_date": TODAY.isoformat(),
            "to_date": TODAY.isoformat(),
        },
    )
    assert all(
        item["category"] != "PAYROLL" for item in entries_after.json()
    )

    listing = await auth_client.get(
        PAYROLL,
        headers=_auth(token),
        params={
            "from_date": TODAY.isoformat(),
            "to_date": TODAY.isoformat(),
        },
    )
    assert listing.status_code == 200
    assert len(listing.json()) == 2

    deleted = await auth_client.delete(
        f"{PAYROLL}/{advance.json()['id']}",
        headers=_auth(token),
    )
    assert deleted.status_code == 204


async def test_payroll_kind_matrix_create_and_update(
    auth_client,
    tenant_users,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, owner)
    partner = await _create_user(
        auth_client,
        token,
        employment_type="PARTNER",
        full_name="Parceiro Matriz",
    )
    mei = await _create_user(
        auth_client,
        token,
        employment_type="MEI",
        full_name="MEI Matriz",
    )

    # EMPLOYEE não pode receber repasse de parceiro.
    employee_payout = await _payroll(
        auth_client,
        token,
        user_id=collaborator.user_id,
        kind="PARTNER_PAYOUT",
        amount="100.00",
    )
    assert employee_payout.status_code == 422
    employee_entry = await _payroll(
        auth_client,
        token,
        user_id=collaborator.user_id,
        kind="PRO_LABORE",
        amount="100.00",
    )
    assert employee_entry.status_code == 201, employee_entry.text
    employee_update = await auth_client.patch(
        f"{PAYROLL}/{employee_entry.json()['id']}",
        headers=_auth(token),
        json={"kind": "PARTNER_PAYOUT"},
    )
    assert employee_update.status_code == 422

    # PARTNER aceita PRO_LABORE e PARTNER_PAYOUT.
    for kind in ("SALARY", "ADVANCE", "COMMISSION_PAYOUT"):
        response = await _payroll(
            auth_client,
            token,
            user_id=partner["id"],
            kind=kind,
            amount="100.00",
        )
        assert response.status_code == 422, (kind, response.text)
    partner_pro_labore = await _payroll(
        auth_client,
        token,
        user_id=partner["id"],
        kind="PRO_LABORE",
        amount="100.00",
    )
    assert partner_pro_labore.status_code == 201, partner_pro_labore.text
    partner_payout = await _payroll(
        auth_client,
        token,
        user_id=partner["id"],
        kind="PARTNER_PAYOUT",
        amount="100.00",
    )
    assert partner_payout.status_code == 201, partner_payout.text
    invalid_partner_update = await auth_client.patch(
        f"{PAYROLL}/{partner_pro_labore.json()['id']}",
        headers=_auth(token),
        json={"kind": "SALARY"},
    )
    assert invalid_partner_update.status_code == 422
    valid_partner_update = await auth_client.patch(
        f"{PAYROLL}/{partner_pro_labore.json()['id']}",
        headers=_auth(token),
        json={"kind": "PARTNER_PAYOUT"},
    )
    assert valid_partner_update.status_code == 200, valid_partner_update.text
    assert valid_partner_update.json()["kind"] == "PARTNER_PAYOUT"

    # MEI aceita somente PARTNER_PAYOUT.
    for kind in ("SALARY", "ADVANCE", "PRO_LABORE", "COMMISSION_PAYOUT"):
        response = await _payroll(
            auth_client,
            token,
            user_id=mei["id"],
            kind=kind,
            amount="100.00",
        )
        assert response.status_code == 422, (kind, response.text)
    mei_payout = await _payroll(
        auth_client,
        token,
        user_id=mei["id"],
        kind="PARTNER_PAYOUT",
        amount="250.00",
    )
    assert mei_payout.status_code == 201, mei_payout.text
    invalid_mei_update = await auth_client.patch(
        f"{PAYROLL}/{mei_payout.json()['id']}",
        headers=_auth(token),
        json={"kind": "PRO_LABORE"},
    )
    assert invalid_mei_update.status_code == 422


async def test_partner_payout_paid_financial_and_dre(
    auth_client,
    tenant_users,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    token = await _login(auth_client, owner)
    account = await _account(auth_client, token)
    partner = await _create_user(
        auth_client,
        token,
        employment_type="PARTNER",
        full_name="Parceiro Financeiro",
    )

    pro_labore = await _payroll(
        auth_client,
        token,
        user_id=partner["id"],
        kind="PRO_LABORE",
        amount="100.00",
        description="Pró-labore mensal",
        status="PAID",
        cash_date=APPT_DAY,
        account_id=account["id"],
        competence_date=APPT_DAY,
    )
    assert pro_labore.status_code == 201, pro_labore.text
    financial_id = pro_labore.json()["financial_entry_id"]
    assert financial_id is not None

    entries = await auth_client.get(
        ENTRIES,
        headers=_auth(token),
        params={
            "from_date": APPT_DAY.isoformat(),
            "to_date": APPT_DAY.isoformat(),
        },
    )
    assert entries.status_code == 200
    before = next(
        item for item in entries.json() if item["id"] == financial_id
    )
    assert before["category"] == "PAYROLL"
    assert before["description"].startswith("Folha:")

    converted = await auth_client.patch(
        f"{PAYROLL}/{pro_labore.json()['id']}",
        headers=_auth(token),
        json={"kind": "PARTNER_PAYOUT"},
    )
    assert converted.status_code == 200, converted.text
    assert converted.json()["financial_entry_id"] == financial_id

    entries_after = await auth_client.get(
        ENTRIES,
        headers=_auth(token),
        params={
            "from_date": APPT_DAY.isoformat(),
            "to_date": APPT_DAY.isoformat(),
        },
    )
    after = next(
        item for item in entries_after.json() if item["id"] == financial_id
    )
    assert after["category"] == "PARTNER_PAYOUT"
    assert after["description"].startswith("Repasse parceiro:")

    payout = await _payroll(
        auth_client,
        token,
        user_id=partner["id"],
        kind="PARTNER_PAYOUT",
        amount="50.00",
        description="Repasse extra",
        status="PAID",
        cash_date=APPT_DAY,
        account_id=account["id"],
        competence_date=APPT_DAY,
    )
    assert payout.status_code == 201, payout.text

    income = await auth_client.post(
        ENTRIES,
        headers=_auth(token),
        json={
            "account_id": account["id"],
            "type": "INCOME",
            "category": "SERVICE",
            "description": "Atendimento",
            "amount": "1000.00",
            "competence_date": APPT_DAY.isoformat(),
            "cash_date": APPT_DAY.isoformat(),
            "status": "PAID",
        },
    )
    assert income.status_code == 201, income.text

    cash = await auth_client.get(
        CASH_FLOW,
        headers=_auth(token),
        params={
            "from_date": APPT_DAY.isoformat(),
            "to_date": APPT_DAY.isoformat(),
        },
    )
    assert cash.status_code == 200, cash.text
    assert cash.json()["outflows"] == "150.00"

    dre = await auth_client.get(
        DRE,
        headers=_auth(token),
        params={
            "from_date": APPT_DAY.isoformat(),
            "to_date": APPT_DAY.isoformat(),
        },
    )
    assert dre.status_code == 200, dre.text
    dre_data = dre.json()
    assert dre_data["gross_revenue"] == "1000.00"
    assert dre_data["costs"] == "150.00"
    assert dre_data["operating_expenses"] == "0.00"
    assert dre_data["net_profit"] == "850.00"


async def test_payroll_settlement_filter(
    auth_client,
    tenant_users,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, owner)
    partner = await _create_user(
        auth_client,
        token,
        employment_type="PARTNER",
        full_name="Parceiro Filtro",
    )
    mei = await _create_user(
        auth_client,
        token,
        employment_type="MEI",
        full_name="MEI Filtro",
    )

    for user_id, kind, amount in (
        (collaborator.user_id, "SALARY", "100.00"),
        (collaborator.user_id, "PRO_LABORE", "50.00"),
        (partner["id"], "PARTNER_PAYOUT", "200.00"),
        (mei["id"], "PARTNER_PAYOUT", "300.00"),
    ):
        response = await _payroll(
            auth_client,
            token,
            user_id=user_id,
            kind=kind,
            amount=amount,
        )
        assert response.status_code == 201, response.text

    params = {
        "from_date": TODAY.isoformat(),
        "to_date": TODAY.isoformat(),
    }
    all_rows = await auth_client.get(
        PAYROLL,
        headers=_auth(token),
        params=params,
    )
    assert all_rows.status_code == 200
    assert len(all_rows.json()) == 4

    payroll_rows = await auth_client.get(
        PAYROLL,
        headers=_auth(token),
        params={**params, "settlement": "PAYROLL"},
    )
    assert payroll_rows.status_code == 200
    assert len(payroll_rows.json()) == 2
    assert all(
        item["kind"] != "PARTNER_PAYOUT"
        for item in payroll_rows.json()
    )

    partner_rows = await auth_client.get(
        PAYROLL,
        headers=_auth(token),
        params={**params, "settlement": "PARTNER"},
    )
    assert partner_rows.status_code == 200
    assert len(partner_rows.json()) == 2
    assert all(
        item["kind"] == "PARTNER_PAYOUT"
        for item in partner_rows.json()
    )

    invalid = await auth_client.get(
        PAYROLL,
        headers=_auth(token),
        params={**params, "settlement": "OUTRO"},
    )
    assert invalid.status_code == 422


async def test_partner_summary_statement_csv_and_audit(
    auth_client,
    tenant_users,
    database_urls,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, owner)
    partner = await _create_user(
        auth_client,
        token,
        employment_type="PARTNER",
        full_name="Parceiro Alfa",
        commission_percentage="30.00",
        commission_base="GROSS",
    )
    mei = await _create_user(
        auth_client,
        token,
        employment_type="MEI",
        full_name="Parceiro Beta",
        commission_percentage="20.00",
        commission_base="GROSS",
    )

    service = await auth_client.post(
        SERVICES,
        headers=_auth(token),
        json={
            "name": f"Serviço Parceiro {uuid4().hex[:5]}",
            "duration_minutes": 60,
            "buffer_minutes": 0,
            "price": "200.00",
            "cost": "20.00",
        },
    )
    assert service.status_code == 201, service.text
    client = await auth_client.post(
        CLIENTS,
        headers=_auth(token),
        json={
            "full_name": f"Cliente Parceiro {uuid4().hex[:6]}",
            "phone": f"119{uuid4().int % 10**8:08d}",
        },
    )
    assert client.status_code == 201, client.text
    appointment = await auth_client.post(
        APPOINTMENTS,
        headers=_auth(token),
        json={
            "client_id": client.json()["id"],
            "service_id": service.json()["id"],
            "collaborator_id": partner["id"],
            "starts_at": _at().isoformat(),
        },
    )
    assert appointment.status_code == 201, appointment.text
    completed = await auth_client.patch(
        f"{APPOINTMENTS}/{appointment.json()['id']}",
        headers=_auth(token),
        json={"status": "COMPLETED"},
    )
    assert completed.status_code == 200, completed.text

    account = await _account(auth_client, token)
    paid = await _payroll(
        auth_client,
        token,
        user_id=partner["id"],
        kind="PARTNER_PAYOUT",
        amount="40.00",
        description="Adiantamento repasse",
        status="PAID",
        cash_date=APPT_DAY,
        account_id=account["id"],
        competence_date=APPT_DAY,
    )
    assert paid.status_code == 201, paid.text
    pending = await _payroll(
        auth_client,
        token,
        user_id=partner["id"],
        kind="PARTNER_PAYOUT",
        amount="25.00",
        description="=SOMA(A1:A2)",
        competence_date=APPT_DAY,
    )
    assert pending.status_code == 201, pending.text

    date_params = {
        "from_date": APPT_DAY.isoformat(),
        "to_date": APPT_DAY.isoformat(),
    }
    summary = await auth_client.get(
        f"{PARTNERS}/summary",
        headers=_auth(token),
        params=date_params,
    )
    assert summary.status_code == 200, summary.text
    summary_rows = summary.json()
    assert [row["full_name"] for row in summary_rows] == [
        "Parceiro Alfa",
        "Parceiro Beta",
    ]
    by_id = {row["user_id"]: row for row in summary_rows}
    partner_summary = by_id[partner["id"]]
    assert partner_summary == {
        "user_id": partner["id"],
        "full_name": "Parceiro Alfa",
        "employment_type": "PARTNER",
        "commission_percentage": "30.00",
        "commission_base": "GROSS",
        "completed_appointments": 1,
        "completed_sales": 0,
        "gross_revenue": "200.00",
        "commission_accrued": "60.00",
        "payouts_paid": "40.00",
        "payouts_pending": "25.00",
        "balance": "20.00",
    }
    mei_summary = by_id[mei["id"]]
    assert mei_summary["employment_type"] == "MEI"
    assert mei_summary["commission_percentage"] == "20.00"
    assert mei_summary["completed_appointments"] == 0
    assert mei_summary["gross_revenue"] == "0.00"
    assert mei_summary["commission_accrued"] == "0.00"
    assert mei_summary["payouts_paid"] == "0.00"
    assert mei_summary["payouts_pending"] == "0.00"
    assert mei_summary["balance"] == "0.00"

    statement = await auth_client.get(
        f"{PARTNERS}/{partner['id']}/statement",
        headers=_auth(token),
        params=date_params,
    )
    assert statement.status_code == 200, statement.text
    data = statement.json()
    assert data["partner"] == {
        "id": partner["id"],
        "full_name": "Parceiro Alfa",
        "employment_type": "PARTNER",
        "commission_percentage": "30.00",
        "commission_base": "GROSS",
    }
    assert data["from_date"] == APPT_DAY.isoformat()
    assert data["to_date"] == APPT_DAY.isoformat()
    assert data["completed_appointments"] == 1
    assert data["completed_sales"] == 0
    assert data["gross_revenue"] == "200.00"
    assert data["commission_accrued"] == "60.00"
    assert data["payouts_paid"] == "40.00"
    assert data["payouts_pending"] == "25.00"
    assert data["balance"] == "20.00"
    assert data["generated_at"]
    assert len(data["payouts"]) == 2
    payouts_by_id = {item["id"]: item for item in data["payouts"]}
    paid_row = payouts_by_id[paid.json()["id"]]
    assert paid_row["status"] == "PAID"
    assert paid_row["amount"] == "40.00"
    assert paid_row["financial_entry_id"] == paid.json()["financial_entry_id"]
    pending_row = payouts_by_id[pending.json()["id"]]
    assert pending_row["status"] == "PENDING"
    assert pending_row["amount"] == "25.00"
    assert pending_row["financial_entry_id"] is None
    assert pending_row["description"] == "=SOMA(A1:A2)"

    exported = await auth_client.get(
        f"{PARTNERS}/{partner['id']}/statement.csv",
        headers=_auth(token),
        params=date_params,
    )
    assert exported.status_code == 200, exported.text
    content_type = exported.headers["content-type"].lower()
    assert content_type.startswith("text/csv")
    assert "charset=utf-8" in content_type
    filename = (
        f"sora-repasse-{partner['id']}-"
        f"{APPT_DAY.isoformat()}-{APPT_DAY.isoformat()}.csv"
    )
    disposition = exported.headers["content-disposition"]
    assert "attachment" in disposition
    assert filename in disposition
    assert "Parceiro Alfa" in exported.text
    assert "60.00" in exported.text
    assert "40.00" in exported.text
    assert "25.00" in exported.text
    assert "20.00" in exported.text
    assert "'=SOMA(A1:A2)" in exported.text

    logs = await _audit_logs(
        database_urls,
        tenant_users.tenant_id,
        [
            "payroll.partner_statement.read",
            "payroll.partner_statement.export",
        ],
    )
    assert {log.action for log in logs} == {
        "payroll.partner_statement.read",
        "payroll.partner_statement.export",
    }
    for log in logs:
        assert log.resource_type == "user"
        assert log.resource_id == partner["id"]
        assert log.actor_user_id == owner.user_id
        assert log.actor_role == "OWNER"
        assert log.details == {
            "from_date": APPT_DAY.isoformat(),
            "to_date": APPT_DAY.isoformat(),
        }

    # Período inválido.
    invalid_order = await auth_client.get(
        f"{PARTNERS}/{partner['id']}/statement",
        headers=_auth(token),
        params={
            "from_date": APPT_DAY.isoformat(),
            "to_date": (APPT_DAY - timedelta(days=1)).isoformat(),
        },
    )
    assert invalid_order.status_code == 422
    too_long = await auth_client.get(
        f"{PARTNERS}/summary",
        headers=_auth(token),
        params={
            "from_date": APPT_DAY.isoformat(),
            "to_date": (APPT_DAY + timedelta(days=367)).isoformat(),
        },
    )
    assert too_long.status_code == 422
    csv_too_long = await auth_client.get(
        f"{PARTNERS}/{partner['id']}/statement.csv",
        headers=_auth(token),
        params={
            "from_date": APPT_DAY.isoformat(),
            "to_date": (APPT_DAY + timedelta(days=367)).isoformat(),
        },
    )
    assert csv_too_long.status_code == 422

    # Usuário inexistente e EMPLOYEE.
    missing = await auth_client.get(
        f"{PARTNERS}/{uuid4()}/statement",
        headers=_auth(token),
        params=date_params,
    )
    assert missing.status_code == 404
    missing_csv = await auth_client.get(
        f"{PARTNERS}/{uuid4()}/statement.csv",
        headers=_auth(token),
        params=date_params,
    )
    assert missing_csv.status_code == 404
    employee_statement = await auth_client.get(
        f"{PARTNERS}/{collaborator.user_id}/statement",
        headers=_auth(token),
        params=date_params,
    )
    assert employee_statement.status_code == 422
    employee_csv = await auth_client.get(
        f"{PARTNERS}/{collaborator.user_id}/statement.csv",
        headers=_auth(token),
        params=date_params,
    )
    assert employee_csv.status_code == 422


async def test_partner_endpoints_rbac_and_cross_tenant(
    auth_client,
    tenant_users,
    auth_user,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    token = await _login(auth_client, owner)
    partner = await _create_user(
        auth_client,
        token,
        employment_type="PARTNER",
        full_name="Parceiro Tenant A",
    )
    params = {
        "from_date": APPT_DAY.isoformat(),
        "to_date": APPT_DAY.isoformat(),
    }

    for role in (UserRole.ADMIN, UserRole.COLLABORATOR):
        role_token = await _login(auth_client, tenant_users.users[role])
        for path in (
            PAYROLL,
            f"{PARTNERS}/summary",
            f"{PARTNERS}/{partner['id']}/statement",
            f"{PARTNERS}/{partner['id']}/statement.csv",
        ):
            response = await auth_client.get(
                path,
                headers=_auth(role_token),
                params=params,
            )
            assert response.status_code == 403, (
                role,
                path,
                response.status_code,
            )

    other_token = await _login(auth_client, auth_user)
    other_summary = await auth_client.get(
        f"{PARTNERS}/summary",
        headers=_auth(other_token),
        params=params,
    )
    assert other_summary.status_code == 200
    assert other_summary.json() == []
    other_statement = await auth_client.get(
        f"{PARTNERS}/{partner['id']}/statement",
        headers=_auth(other_token),
        params=params,
    )
    assert other_statement.status_code == 404
    other_csv = await auth_client.get(
        f"{PARTNERS}/{partner['id']}/statement.csv",
        headers=_auth(other_token),
        params=params,
    )
    assert other_csv.status_code == 404

    other_partner = await _create_user(
        auth_client,
        other_token,
        employment_type="PARTNER",
        full_name="Parceiro Tenant B",
    )
    tenant_a_summary = await auth_client.get(
        f"{PARTNERS}/summary",
        headers=_auth(token),
        params=params,
    )
    assert tenant_a_summary.status_code == 200
    assert [row["user_id"] for row in tenant_a_summary.json()] == [
        partner["id"]
    ]
    cross_statement = await auth_client.get(
        f"{PARTNERS}/{other_partner['id']}/statement",
        headers=_auth(token),
        params=params,
    )
    assert cross_statement.status_code == 404
    other_tenant_summary = await auth_client.get(
        f"{PARTNERS}/summary",
        headers=_auth(other_token),
        params=params,
    )
    assert other_tenant_summary.status_code == 200
    assert [row["user_id"] for row in other_tenant_summary.json()] == [
        other_partner["id"]
    ]


async def test_payroll_is_owner_only_and_cross_tenant_hidden(
    auth_client,
    tenant_users,
    auth_user,
) -> None:
    owner = tenant_users.users[UserRole.OWNER]
    collaborator = tenant_users.users[UserRole.COLLABORATOR]
    token = await _login(auth_client, owner)
    entry = await _payroll(
        auth_client,
        token,
        user_id=collaborator.user_id,
        kind="PRO_LABORE",
        amount="2000.00",
        description="Pró-labore",
    )
    assert entry.status_code == 201

    params = {
        "from_date": TODAY.isoformat(),
        "to_date": TODAY.isoformat(),
    }
    for role in (UserRole.ADMIN, UserRole.COLLABORATOR):
        other_token = await _login(auth_client, tenant_users.users[role])
        for path in (
            PAYROLL,
            f"{PARTNERS}/summary",
            f"{PARTNERS}/{collaborator.user_id}/statement",
            f"{PARTNERS}/{collaborator.user_id}/statement.csv",
        ):
            forbidden = await auth_client.get(
                path,
                headers=_auth(other_token),
                params=params,
            )
            assert forbidden.status_code == 403

    other_token = await _login(auth_client, auth_user)
    other_list = await auth_client.get(
        PAYROLL,
        headers=_auth(other_token),
        params=params,
    )
    assert other_list.status_code == 200
    assert other_list.json() == []

    cross = await auth_client.delete(
        f"{PAYROLL}/{entry.json()['id']}",
        headers=_auth(other_token),
    )
    assert cross.status_code == 404

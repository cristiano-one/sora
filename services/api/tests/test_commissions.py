"""Testes da precedência de comissões (regra específica > profissional > empresa)."""

from decimal import Decimal
from uuid import uuid4

from app.models import (
    CommissionBase,
    CommissionRule,
    CommissionTargetType,
    InventoryItem,
    Service,
    TenantSettings,
    User,
    UserRole,
)
from app.modules.commissions import (
    CommissionContext,
    CommissionSource,
    resolve_commission,
)


def _user(
    *,
    percentage: Decimal | None = None,
    base: CommissionBase = CommissionBase.GROSS,
    product_commission: bool = False,
) -> User:
    return User(
        id=uuid4(),
        tenant_id=uuid4(),
        email="prof@example.com",
        hashed_password="hash",
        full_name="Profissional",
        role=UserRole.COLLABORATOR,
        commission_percentage=percentage,
        commission_base=base,
        can_earn_product_commission=product_commission,
    )


def _service(
    *,
    percentage: Decimal | None = None,
    base: CommissionBase = CommissionBase.GROSS,
) -> Service:
    return Service(
        id=uuid4(),
        tenant_id=uuid4(),
        name="Coloração",
        duration_minutes=60,
        buffer_minutes=10,
        price=Decimal("200.00"),
        cost=Decimal("50.00"),
        commission_percentage=percentage,
        commission_base=base,
    )


def _product(
    *,
    percentage: Decimal | None = None,
    base: CommissionBase = CommissionBase.GROSS,
) -> InventoryItem:
    return InventoryItem(
        id=uuid4(),
        tenant_id=uuid4(),
        name="Shampoo",
        unit="un",
        quantity=Decimal("10"),
        min_quantity=Decimal("1"),
        unit_cost=Decimal("30.00"),
        commission_percentage=percentage,
        commission_base=base,
    )


def _settings(
    *,
    percentage: Decimal | None = None,
    base: CommissionBase = CommissionBase.GROSS,
) -> TenantSettings:
    return TenantSettings(
        tenant_id=uuid4(),
        default_commission_percentage=percentage,
        default_commission_base=base,
    )


def _rule(
    *,
    user_id,
    service_id=None,
    inventory_item_id=None,
    percentage: Decimal | None = None,
    base: CommissionBase = CommissionBase.GROSS,
) -> CommissionRule:
    target_type = (
        CommissionTargetType.SERVICE
        if service_id is not None
        else CommissionTargetType.PRODUCT
    )
    return CommissionRule(
        id=uuid4(),
        tenant_id=uuid4(),
        user_id=user_id,
        target_type=target_type,
        service_id=service_id,
        inventory_item_id=inventory_item_id,
        percentage=percentage,
        base=base,
        is_active=True,
    )


def test_specific_service_rule_wins() -> None:
    user = _user(percentage=Decimal("10.00"))
    service = _service()
    settings = _settings(percentage=Decimal("5.00"))
    rule = _rule(
        user_id=user.id,
        service_id=service.id,
        percentage=Decimal("20.00"),
        base=CommissionBase.NET,
    )
    context = CommissionContext(
        settings=settings,
        rules={(CommissionTargetType.SERVICE, service.id, user.id): rule},
    )

    result = resolve_commission(
        context,
        user,
        gross=service.price,
        cost=service.cost,
        service=service,
    )

    assert result.source == CommissionSource.SERVICE_RULE
    assert result.rule_id == rule.id
    assert result.base == CommissionBase.NET
    assert result.base_amount == Decimal("150.00")
    assert result.amount == Decimal("30.00")  # 150 * 20%


def test_professional_default_when_no_specific_rule() -> None:
    user = _user(percentage=Decimal("10.00"), base=CommissionBase.GROSS)
    service = _service()
    context = CommissionContext(settings=_settings(percentage=Decimal("5.00")), rules={})

    result = resolve_commission(
        context,
        user,
        gross=service.price,
        cost=service.cost,
        service=service,
    )

    assert result.source == CommissionSource.PROFESSIONAL_DEFAULT
    assert result.amount == Decimal("20.00")


def test_company_default_when_professional_has_none() -> None:
    user = _user()
    service = _service()
    context = CommissionContext(
        settings=_settings(percentage=Decimal("5.00")),
        rules={},
    )

    result = resolve_commission(
        context,
        user,
        gross=service.price,
        cost=service.cost,
        service=service,
    )

    assert result.source == CommissionSource.TENANT_DEFAULT
    assert result.amount == Decimal("10.00")


def test_no_rule_returns_zero() -> None:
    user = _user()
    service = _service()
    context = CommissionContext(settings=_settings(), rules={})

    result = resolve_commission(
        context,
        user,
        gross=service.price,
        cost=service.cost,
        service=service,
    )

    assert result.source == CommissionSource.NONE
    assert result.amount == Decimal("0.00")


def test_product_rule_is_specific_and_wins() -> None:
    user = _user(percentage=Decimal("10.00"), product_commission=True)
    product = _product()
    rule = _rule(
        user_id=user.id,
        inventory_item_id=product.id,
        percentage=Decimal("15.00"),
    )
    context = CommissionContext(
        settings=_settings(percentage=Decimal("5.00")),
        rules={(CommissionTargetType.PRODUCT, product.id, user.id): rule},
    )

    result = resolve_commission(
        context,
        user,
        gross=Decimal("100.00"),
        cost=Decimal("30.00"),
        product=product,
    )

    assert result.source == CommissionSource.PRODUCT_RULE
    assert result.amount == Decimal("15.00")


def test_service_default_wins_over_professional_default() -> None:
    user = _user(percentage=Decimal("40.00"))
    service = _service(percentage=Decimal("20.00"))
    context = CommissionContext(settings=_settings(), rules={})

    result = resolve_commission(
        context,
        user,
        gross=service.price,
        cost=service.cost,
        service=service,
    )

    assert result.source == CommissionSource.SERVICE_DEFAULT
    assert result.amount == Decimal("40.00")


def test_product_default_wins_when_enabled() -> None:
    user = _user(percentage=Decimal("10.00"), product_commission=True)
    product = _product(percentage=Decimal("20.00"))
    context = CommissionContext(settings=_settings(), rules={})

    result = resolve_commission(
        context,
        user,
        gross=Decimal("100.00"),
        cost=Decimal("30.00"),
        product=product,
    )

    assert result.source == CommissionSource.PRODUCT_DEFAULT
    assert result.amount == Decimal("20.00")


def test_product_commission_requires_professional_enablement() -> None:
    user = _user(percentage=Decimal("10.00"), product_commission=False)
    product = _product(percentage=Decimal("20.00"))
    context = CommissionContext(settings=_settings(), rules={})

    result = resolve_commission(
        context,
        user,
        gross=Decimal("100.00"),
        cost=Decimal("30.00"),
        product=product,
    )

    assert result.source == CommissionSource.NONE
    assert result.amount == Decimal("0.00")


def test_enabled_product_without_default_falls_back_to_professional() -> None:
    user = _user(percentage=Decimal("10.00"), product_commission=True)
    product = _product()
    context = CommissionContext(settings=_settings(), rules={})

    result = resolve_commission(
        context,
        user,
        gross=Decimal("100.00"),
        cost=Decimal("30.00"),
        product=product,
    )

    assert result.source == CommissionSource.PROFESSIONAL_DEFAULT
    assert result.amount == Decimal("10.00")

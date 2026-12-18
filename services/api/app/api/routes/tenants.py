"""Endpoints de tenants: cadastro de empresa e leitura do tenant atual."""

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.schemas.tenants import (
    CurrentTenantResponse,
    OwnerCreatedResponse,
    TenantAppearanceResponse,
    TenantCreatedResponse,
    TenantCreateRequest,
    TenantSettingsResponse,
    TenantSettingsUpdateRequest,
)
from app.core.audit import client_ip, record_audit
from app.core.auth.dependencies import (
    Principal,
    get_current_principal,
    get_tenant_session,
    require_roles,
)
from app.db.session import get_session
from app.models import Tenant, UserRole
from app.modules.tenants.export import export_tenant_data
from app.modules.tenants.service import (
    SlugAlreadyExistsError,
    create_tenant_with_owner,
)
from app.modules.tenants.settings import (
    DEFAULT_THEME_COLOR,
    TenantSettingsValidationError,
    get_tenant_settings,
    get_tenant_settings_response,
    update_tenant_settings,
)

router = APIRouter(prefix="/tenants", tags=["tenants"])

_require_owner_or_admin = require_roles(UserRole.OWNER, UserRole.ADMIN)
_require_owner = require_roles(UserRole.OWNER)


@router.post(
    "",
    response_model=TenantCreatedResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Cadastra empresa e OWNER inicial",
)
async def create_tenant(
    body: TenantCreateRequest,
    session: AsyncSession = Depends(get_session),
) -> TenantCreatedResponse:
    try:
        tenant, owner = await create_tenant_with_owner(
            session,
            name=body.name,
            slug=body.slug,
            tax_regime=body.tax_regime,
            business_profile=body.business_profile,
            owner_full_name=body.owner_full_name,
            owner_email=str(body.owner_email),
            owner_password=body.owner_password,
        )
    except SlugAlreadyExistsError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Slug indisponível",
        ) from exc

    return TenantCreatedResponse(
        id=tenant.id,
        name=tenant.name,
        slug=tenant.slug,
        tax_regime=tenant.tax_regime,
        business_profile=tenant.business_profile,
        owner=OwnerCreatedResponse(
            id=owner.id,
            email=owner.email,
            full_name=owner.full_name,
            role=owner.role,
        ),
    )


@router.get(
    "/current",
    response_model=CurrentTenantResponse,
    summary="Retorna o tenant do usuário autenticado",
)
async def current_tenant(
    principal: Principal = Depends(_require_owner_or_admin),
    session: AsyncSession = Depends(get_tenant_session),
) -> CurrentTenantResponse:
    tenant = await session.get(Tenant, principal.tenant_id)
    if tenant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tenant não encontrado",
        )
    return CurrentTenantResponse(
        id=tenant.id,
        name=tenant.name,
        slug=tenant.slug,
        tax_regime=tenant.tax_regime,
        business_profile=tenant.business_profile,
    )


@router.get(
    "/appearance",
    response_model=TenantAppearanceResponse,
    summary="Retorna somente a cor primária do tenant para autenticados",
)
async def current_tenant_appearance(
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_tenant_session),
) -> TenantAppearanceResponse:
    settings = await get_tenant_settings(session, principal.tenant_id)
    return TenantAppearanceResponse(
        theme_primary_color=(
            settings.theme_primary_color
            if settings is not None
            else DEFAULT_THEME_COLOR
        ),
        locale=(settings.locale if settings is not None else "pt-BR"),
    )


@router.get(
    "/settings",
    response_model=TenantSettingsResponse,
    summary="Retorna configurações de sinal, score e tema",
)
async def current_tenant_settings(
    principal: Principal = Depends(_require_owner_or_admin),
    session: AsyncSession = Depends(get_tenant_session),
) -> TenantSettingsResponse:
    return await get_tenant_settings_response(session, principal.tenant_id)


@router.patch(
    "/settings",
    response_model=TenantSettingsResponse,
    summary="Atualiza configurações de sinal, score e tema",
)
async def update_tenant_settings_endpoint(
    body: TenantSettingsUpdateRequest,
    principal: Principal = Depends(_require_owner_or_admin),
    session: AsyncSession = Depends(get_tenant_session),
) -> TenantSettingsResponse:
    changes = body.model_dump(exclude_unset=True)
    ai_fields = {
        "ai_provider",
        "ai_model",
        "ai_transcription_model",
        "ai_api_key",
        "clear_ai_api_key",
    }
    if principal.role is not UserRole.OWNER and ai_fields.intersection(changes):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Somente o proprietário altera o provedor de IA.",
        )
    try:
        return await update_tenant_settings(
            session,
            tenant_id=principal.tenant_id,
            changes=changes,
        )
    except TenantSettingsValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc


@router.get(
    "/export",
    summary="Exporta todos os dados da clínica (portabilidade LGPD)",
)
async def export_tenant_endpoint(
    request: Request,
    principal: Principal = Depends(_require_owner),
    session: AsyncSession = Depends(get_tenant_session),
) -> JSONResponse:
    data = await export_tenant_data(session, tenant_id=principal.tenant_id)
    await record_audit(
        session,
        tenant_id=principal.tenant_id,
        actor=principal,
        action="tenant.export",
        resource_type="tenant",
        resource_id=principal.tenant_id,
        ip_address=client_ip(request),
    )
    return JSONResponse(
        content=data,
        headers={
            "Content-Disposition": (f'attachment; filename="sora-dados-{principal.tenant_id}.json"')
        },
    )

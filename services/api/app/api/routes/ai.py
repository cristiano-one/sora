"""Endpoints da SORA IA: webhook interno e central de conversas."""

import json
import time
from datetime import date
from uuid import UUID

from fastapi import (
    APIRouter,
    Depends,
    File,
    HTTPException,
    Query,
    Request,
    UploadFile,
    status,
)
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.schemas.ai import (
    AiCheckinResponse,
    AiCommandConfirmRequest,
    AiCommandConfirmResponse,
    AiCommandRequest,
    AiCommandResponse,
    AiConversationDetailResponse,
    AiConversationReplyRequest,
    AiConversationResponse,
    AiDraftResponse,
    AiMessageResponse,
    AiModelsResponse,
    AiProviderTestResponse,
    AiSummaryResponse,
    AiTranscriptionResponse,
    BirthdayCreditResponse,
    BirthdayCreditRunResponse,
    WhatsAppSimulationRequest,
    WhatsAppWebhookRequest,
    WhatsAppWebhookResponse,
)
from app.api.schemas.finance import FinancialEntryResponse
from app.core.audit import client_ip, record_audit
from app.core.auth.dependencies import (
    Principal,
    get_current_principal,
    get_tenant_session,
    require_ai_inbox,
    require_roles,
)
from app.core.config import settings
from app.core.internal_auth import verify_internal_token
from app.core.redis import get_redis, tenant_key
from app.db.session import get_session
from app.integrations.groq import GroqError
from app.models import AppointmentStatus, Tenant, TenantSettings, UserRole
from app.modules.agenda.public_service import PublicBookingError
from app.modules.ai.commands import (
    AiCommandDraftForbiddenError,
    AiCommandDraftNotFoundError,
    AiCommandExecutionError,
    AiCommandRateLimitError,
    AiCommandUnavailableError,
    confirm_draft,
    run_command,
)
from app.modules.ai.llm import test_provider
from app.modules.ai.providers import (
    ChatProviderError,
    list_chat_models,
    supported_chat_providers,
)
from app.modules.ai.service import (
    AiApprovalError,
    AiConversationNotFoundError,
    AiTenantNotFoundError,
    ai_summary,
    approve_conversation,
    close_conversation,
    conversation_detail,
    create_birthday_credits,
    handle_whatsapp_message,
    list_birthday_credits,
    list_conversations,
    list_inbox_checkins,
    send_human_message,
    takeover_conversation,
)
from app.modules.ai.transcription import (
    AiTranscriptionError,
    transcribe_command_audio,
)

router = APIRouter(prefix="/ai", tags=["sora-ai"])

_require_manager = require_roles(UserRole.OWNER, UserRole.ADMIN)
_require_owner = require_roles(UserRole.OWNER)
_require_ai_inbox = require_ai_inbox


@router.post(
    "/whatsapp/webhook",
    response_model=WhatsAppWebhookResponse,
    dependencies=[Depends(verify_internal_token)],
    summary="Recebe mensagem do roteador interno do WhatsApp",
)
async def whatsapp_webhook_endpoint(
    body: WhatsAppWebhookRequest,
    session: AsyncSession = Depends(get_session),
    redis: Redis = Depends(get_redis),
) -> WhatsAppWebhookResponse:
    try:
        return await handle_whatsapp_message(
            session,
            redis,
            tenant_slug=body.tenant_slug,
            phone=body.phone,
            text=body.text,
        )
    except AiTenantNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Clínica não encontrada",
        ) from exc
    except PublicBookingError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc


@router.post(
    "/whatsapp/simulate",
    response_model=WhatsAppWebhookResponse,
    summary="Simula uma mensagem de WhatsApp na central (sem enviar)",
)
async def simulate_whatsapp_endpoint(
    body: WhatsAppSimulationRequest,
    request: Request,
    principal: Principal = Depends(_require_manager),
    session: AsyncSession = Depends(get_tenant_session),
    redis: Redis = Depends(get_redis),
) -> WhatsAppWebhookResponse:
    tenant = await session.get(Tenant, principal.tenant_id)
    if tenant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Clínica não encontrada",
        )
    try:
        result = await handle_whatsapp_message(
            session,
            redis,
            tenant_slug=tenant.slug,
            phone=body.phone,
            text=body.text,
            deliver=False,
        )
    except (AiTenantNotFoundError, PublicBookingError) as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    await record_audit(
        session,
        tenant_id=principal.tenant_id,
        actor=principal,
        action="ai.whatsapp.simulate",
        resource_type="ai_conversation",
        resource_id=result.conversation_id,
        ip_address=client_ip(request),
        details={"intent": result.intent},
    )
    return result


@router.post(
    "/provider/test",
    response_model=AiProviderTestResponse,
    summary="Testa a conexão com o provedor de IA da clínica",
)
async def test_provider_endpoint(
    request: Request,
    principal: Principal = Depends(_require_owner),
    session: AsyncSession = Depends(get_tenant_session),
) -> AiProviderTestResponse:
    tenant_settings = await session.get(
        TenantSettings,
        principal.tenant_id,
    )
    if (
        tenant_settings is None
        or tenant_settings.ai_provider != "groq"
        or not tenant_settings.ai_api_key_encrypted
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Configure e salve a chave da Groq antes de testar.",
        )
    started = time.perf_counter()
    try:
        reply = await test_provider(tenant_settings=tenant_settings)
    except GroqError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc
    latency_ms = int((time.perf_counter() - started) * 1000)
    await record_audit(
        session,
        tenant_id=principal.tenant_id,
        actor=principal,
        action="ai.provider.test",
        resource_type="tenant_settings",
        resource_id=principal.tenant_id,
        ip_address=client_ip(request),
        details={
            "provider": tenant_settings.ai_provider,
            "model": tenant_settings.ai_model,
            "latency_ms": latency_ms,
        },
    )
    return AiProviderTestResponse(
        ok=True,
        provider=tenant_settings.ai_provider,
        model=tenant_settings.ai_model,
        latency_ms=latency_ms,
        reply=reply,
    )


@router.get(
    "/models",
    response_model=AiModelsResponse,
    summary="Lista os modelos de chat disponíveis no provedor de IA",
)
async def models_endpoint(
    principal: Principal = Depends(_require_manager),
    session: AsyncSession = Depends(get_tenant_session),
    redis: Redis = Depends(get_redis),
) -> AiModelsResponse:
    tenant_settings = await session.get(TenantSettings, principal.tenant_id)
    if (
        tenant_settings is None
        or tenant_settings.ai_provider not in supported_chat_providers()
        or not tenant_settings.ai_api_key_encrypted
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=("Configure o provedor de IA e salve a chave antes de listar os modelos."),
        )

    cache_key = tenant_key(
        principal.tenant_id,
        "ai",
        "models",
        tenant_settings.ai_provider,
        "v3",
    )
    cached = await redis.get(cache_key)
    if cached:
        try:
            cached_data = json.loads(cached)
        except ValueError:
            cached_data = None
        if isinstance(cached_data, dict):
            chat_models = cached_data.get("models")
            transcription_models = cached_data.get("transcription_models")
            if isinstance(chat_models, list) and chat_models:
                return AiModelsResponse(
                    provider=tenant_settings.ai_provider,
                    models=[str(item) for item in chat_models],
                    transcription_models=[str(item) for item in (transcription_models or [])],
                )

    try:
        all_models = await list_chat_models(tenant_settings)
    except ChatProviderError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc

    transcription_models = [
        item for item in all_models if "whisper" in item.lower() or "transcribe" in item.lower()
    ]
    chat_models = [
        item
        for item in all_models
        if item not in transcription_models and "tts" not in item.lower()
    ]
    await redis.set(
        cache_key,
        json.dumps(
            {
                "models": chat_models,
                "transcription_models": transcription_models,
            }
        ),
        ex=settings.groq_models_cache_seconds,
    )
    return AiModelsResponse(
        provider=tenant_settings.ai_provider,
        models=chat_models,
        transcription_models=transcription_models,
    )


@router.get(
    "/summary",
    response_model=AiSummaryResponse,
    summary="Resumo diário da SORA IA",
)
async def summary_endpoint(
    day: date | None = Query(default=None, alias="date"),
    principal: Principal = Depends(_require_ai_inbox),
    session: AsyncSession = Depends(get_tenant_session),
) -> AiSummaryResponse:
    return await ai_summary(
        session,
        tenant_id=principal.tenant_id,
        day=day,
    )


@router.get(
    "/birthday-credits",
    response_model=list[BirthdayCreditResponse],
    summary="Lista créditos de aniversário gerados",
)
async def birthday_credits_endpoint(
    year: str | None = Query(default=None),
    principal: Principal = Depends(_require_manager),
    session: AsyncSession = Depends(get_tenant_session),
) -> list[BirthdayCreditResponse]:
    return await list_birthday_credits(session, year=year)


@router.post(
    "/birthday-credits/run",
    response_model=BirthdayCreditRunResponse,
    summary="Gera créditos para aniversariantes dos próximos 7 dias",
)
async def run_birthday_credits_endpoint(
    request: Request,
    principal: Principal = Depends(_require_manager),
    session: AsyncSession = Depends(get_tenant_session),
) -> BirthdayCreditRunResponse:
    result = await create_birthday_credits(
        session,
        tenant_id=principal.tenant_id,
    )
    await record_audit(
        session,
        tenant_id=principal.tenant_id,
        actor=principal,
        action="ai.birthday_credits.run",
        resource_type="client_credit",
        resource_id=None,
        ip_address=client_ip(request),
        details={"created": result.created, "year": result.year},
    )
    return result


@router.get(
    "/inbox/checkins",
    response_model=list[AiCheckinResponse],
    summary="Lista check-ins do dia para a recepção",
)
async def inbox_checkins_endpoint(
    day: date | None = Query(default=None, alias="date"),
    principal: Principal = Depends(_require_ai_inbox),
    session: AsyncSession = Depends(get_tenant_session),
) -> list[AiCheckinResponse]:
    return await list_inbox_checkins(session, day=day)


@router.get(
    "/conversations",
    response_model=list[AiConversationResponse],
    summary="Lista conversas da central",
)
async def conversations_endpoint(
    principal: Principal = Depends(_require_ai_inbox),
    session: AsyncSession = Depends(get_tenant_session),
) -> list[AiConversationResponse]:
    return await list_conversations(
        session,
        mask_phone=principal.role is UserRole.COLLABORATOR,
    )


@router.get(
    "/conversations/{conversation_id}",
    response_model=AiConversationDetailResponse,
    summary="Detalhe e histórico de uma conversa",
)
async def conversation_detail_endpoint(
    conversation_id: UUID,
    principal: Principal = Depends(_require_ai_inbox),
    session: AsyncSession = Depends(get_tenant_session),
) -> AiConversationDetailResponse:
    try:
        return await conversation_detail(
            session,
            conversation_id,
            mask_phone=principal.role is UserRole.COLLABORATOR,
        )
    except AiConversationNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversa não encontrada",
        ) from exc


@router.post(
    "/conversations/{conversation_id}/takeover",
    response_model=AiConversationDetailResponse,
    summary="Assume a conversa (atendimento humano)",
)
async def takeover_endpoint(
    conversation_id: UUID,
    request: Request,
    principal: Principal = Depends(_require_ai_inbox),
    session: AsyncSession = Depends(get_tenant_session),
) -> AiConversationDetailResponse:
    try:
        result = await takeover_conversation(
            session,
            tenant_id=principal.tenant_id,
            conversation_id=conversation_id,
            mask_phone=principal.role is UserRole.COLLABORATOR,
        )
    except AiConversationNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversa não encontrada",
        ) from exc
    await record_audit(
        session,
        tenant_id=principal.tenant_id,
        actor=principal,
        action="ai.conversation.takeover",
        resource_type="ai_conversation",
        resource_id=conversation_id,
        ip_address=client_ip(request),
    )
    return result


@router.post(
    "/conversations/{conversation_id}/approve",
    response_model=AiConversationDetailResponse,
    summary="Aprova uma exceção solicitada pelo cliente",
)
async def approve_endpoint(
    conversation_id: UUID,
    request: Request,
    principal: Principal = Depends(_require_ai_inbox),
    session: AsyncSession = Depends(get_tenant_session),
) -> AiConversationDetailResponse:
    try:
        result = await approve_conversation(
            session,
            tenant_id=principal.tenant_id,
            conversation_id=conversation_id,
            mask_phone=principal.role is UserRole.COLLABORATOR,
        )
    except AiConversationNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversa não encontrada",
        ) from exc
    except AiApprovalError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Conversa não está aguardando aprovação",
        ) from exc
    await record_audit(
        session,
        tenant_id=principal.tenant_id,
        actor=principal,
        action="ai.conversation.approve",
        resource_type="ai_conversation",
        resource_id=conversation_id,
        ip_address=client_ip(request),
    )
    return result


@router.post(
    "/conversations/{conversation_id}/messages",
    response_model=AiMessageResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Envia resposta humana pela central",
)
async def human_message_endpoint(
    conversation_id: UUID,
    body: AiConversationReplyRequest,
    request: Request,
    principal: Principal = Depends(_require_ai_inbox),
    session: AsyncSession = Depends(get_tenant_session),
) -> AiMessageResponse:
    try:
        message = await send_human_message(
            session,
            tenant_id=principal.tenant_id,
            conversation_id=conversation_id,
            content=body.content,
        )
    except AiConversationNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversa não encontrada",
        ) from exc
    await record_audit(
        session,
        tenant_id=principal.tenant_id,
        actor=principal,
        action="ai.conversation.reply",
        resource_type="ai_conversation",
        resource_id=conversation_id,
        ip_address=client_ip(request),
    )
    return message


@router.post(
    "/conversations/{conversation_id}/close",
    response_model=AiConversationDetailResponse,
    summary="Encerra uma conversa",
)
async def close_endpoint(
    conversation_id: UUID,
    request: Request,
    principal: Principal = Depends(_require_ai_inbox),
    session: AsyncSession = Depends(get_tenant_session),
    redis: Redis = Depends(get_redis),
) -> AiConversationDetailResponse:
    try:
        result = await close_conversation(
            session,
            tenant_id=principal.tenant_id,
            conversation_id=conversation_id,
            redis=redis,
            mask_phone=principal.role is UserRole.COLLABORATOR,
        )
    except AiConversationNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversa não encontrada",
        ) from exc
    await record_audit(
        session,
        tenant_id=principal.tenant_id,
        actor=principal,
        action="ai.conversation.close",
        resource_type="ai_conversation",
        resource_id=conversation_id,
        ip_address=client_ip(request),
    )
    return result


# ==============================================================================
# Central de Comando da SORA IA (voz/texto) — disponível para os 3 níveis
# ==============================================================================


@router.post(
    "/command",
    response_model=AiCommandResponse,
    summary="Executa um comando em texto e devolve rascunhos para confirmação",
)
async def command_endpoint(
    request: Request,
    body: AiCommandRequest,
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_tenant_session),
    redis: Redis = Depends(get_redis),
) -> AiCommandResponse:
    try:
        reply, drafts, conversation_id = await run_command(
            session,
            redis,
            principal=principal,
            text=body.text,
            conversation_id=body.conversation_id,
        )
    except AiCommandUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc
    except AiCommandRateLimitError as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=str(exc),
        ) from exc
    except AiCommandExecutionError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc

    await record_audit(
        session,
        tenant_id=principal.tenant_id,
        actor=principal,
        action="ai.command",
        resource_type="ai_command",
        resource_id=None,
        ip_address=client_ip(request),
        details={
            "role": principal.role.value,
            "drafts": len(drafts),
        },
    )
    return AiCommandResponse(
        conversation_id=conversation_id,
        reply=reply,
        drafts=[
            AiDraftResponse(
                id=draft.id,
                kind=draft.kind.value,
                summary=draft.summary,
            )
            for draft in drafts
        ],
    )


@router.post(
    "/command/confirm",
    response_model=AiCommandConfirmResponse,
    summary="Confirma e executa um rascunho criado pela SORA IA",
)
async def confirm_command_endpoint(
    request: Request,
    body: AiCommandConfirmRequest,
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_tenant_session),
    redis: Redis = Depends(get_redis),
) -> AiCommandConfirmResponse:
    try:
        result = await confirm_draft(
            session,
            redis,
            principal=principal,
            draft_id=body.draft_id,
        )
    except AiCommandDraftNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except AiCommandDraftForbiddenError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        ) from exc
    except AiCommandExecutionError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc

    if isinstance(result, FinancialEntryResponse):
        await record_audit(
            session,
            tenant_id=principal.tenant_id,
            actor=principal,
            action="ai.command.confirm",
            resource_type="financial_entry",
            resource_id=result.id,
            ip_address=client_ip(request),
            details={
                "draft_id": str(body.draft_id),
                "kind": "expense",
                "status": result.status.value,
                "category": result.category.value,
                "amount": str(result.amount),
                "role": principal.role.value,
            },
        )
        return AiCommandConfirmResponse(
            message="Despesa lançada com sucesso.",
            kind="expense",
            expense_id=result.id,
            expense_amount=result.amount,
            expense_category=result.category.value,
            expense_description=result.description,
            expense_competence_date=result.competence_date,
            expense_cash_date=result.cash_date,
            expense_status=result.status.value,
        )

    cancelled = result.status == AppointmentStatus.CANCELLED
    await record_audit(
        session,
        tenant_id=principal.tenant_id,
        actor=principal,
        action="ai.command.confirm",
        resource_type="appointment",
        resource_id=result.id,
        ip_address=client_ip(request),
        details={
            "draft_id": str(body.draft_id),
            "status": result.status.value,
            "role": principal.role.value,
        },
    )
    return AiCommandConfirmResponse(
        message=("Agendamento cancelado." if cancelled else "Agendamento confirmado com sucesso."),
        kind="appointment",
        appointment_id=result.id,
        status=result.status.value,
        starts_at=result.starts_at,
        service_name=result.service.name,
        client_name=result.client.full_name,
        collaborator_name=result.collaborator.full_name,
    )


@router.post(
    "/command/transcribe",
    response_model=AiTranscriptionResponse,
    summary="Transcreve o áudio de um comando de voz",
)
async def transcribe_command_endpoint(
    file: UploadFile = File(...),
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_tenant_session),
) -> AiTranscriptionResponse:
    data = await file.read(settings.groq_audio_max_bytes + 1)
    try:
        text = await transcribe_command_audio(
            session,
            principal=principal,
            filename=file.filename or "audio.webm",
            content_type=file.content_type or "",
            data=data,
        )
    except AiTranscriptionError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    return AiTranscriptionResponse(text=text)

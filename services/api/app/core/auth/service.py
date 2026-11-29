"""Regras de autenticação: login, refresh rotativo e revogação."""

import asyncio
import time
import uuid
from collections.abc import Awaitable
from datetime import datetime
from typing import Any, cast
from uuid import UUID

from redis.asyncio import Redis
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth.schemas import TokenPair
from app.core.auth.security import (
    InvalidTokenError,
    TokenType,
    create_access_token,
    create_refresh_token,
    decode_token,
    denylist_key,
    refresh_key,
    refresh_reuse_key,
    revoked_at_key,
    verify_dummy_password,
    verify_password,
)
from app.core.config import settings
from app.db.rls import set_tenant_context
from app.models.user import User


class InvalidCredentialsError(Exception):
    """Credenciais inválidas (mensagem pública sempre genérica)."""


class InvalidRefreshTokenError(Exception):
    """Refresh token inválido, expirado, revogado ou reutilizado."""


# Reivindica o refresh token de forma atômica. Se outra requisição já estiver
# rotacionando (ou tiver acabado de rotacionar), devolve o marcador/par para
# tolerar a corrida de múltiplas abas sem derrubar a sessão.
_REFRESH_CLAIM_SCRIPT = """
local stored = redis.call('GET', KEYS[1])
if stored then
  redis.call('DEL', KEYS[1])
  redis.call('SET', KEYS[2], ARGV[1], 'EX', ARGV[2])
  return {1, stored}
end
local reused = redis.call('GET', KEYS[2])
if reused then
  return {2, reused}
end
return {0}
"""

_REFRESH_PROCESSING = "processing"
_REFRESH_PROCESSING_TTL_SECONDS = 5
_REFRESH_WAIT_ATTEMPTS = 20
_REFRESH_WAIT_INTERVAL_SECONDS = 0.1


async def revoke_access_token(
    redis: Redis,
    *,
    tenant_id: UUID,
    jti: str,
    expires_at: datetime,
) -> None:
    """Adiciona o access token à denylist até seu vencimento."""
    ttl = int(expires_at.timestamp()) - int(time.time())
    if ttl > 0:
        await redis.set(denylist_key(tenant_id, jti), "1", ex=ttl)


async def revoke_refresh_token(
    redis: Redis,
    *,
    tenant_id: UUID,
    user_id: UUID,
    refresh_token: str,
) -> None:
    """Remove o refresh token do Redis (idempotente e sem vazar erros)."""
    try:
        payload = decode_token(refresh_token, expected_type=TokenType.REFRESH)
    except InvalidTokenError:
        return
    if payload.tenant_id == tenant_id and payload.user_id == user_id:
        await redis.delete(refresh_key(payload.tenant_id, payload.jti))


async def revoke_all_sessions(
    redis: Redis,
    *,
    tenant_id: UUID,
    user_id: UUID,
) -> None:
    """Invalida todos os tokens do usuário a partir de agora."""
    ttl = settings.jwt_refresh_token_expire_days * 24 * 60 * 60
    await redis.set(
        revoked_at_key(tenant_id, user_id),
        str(int(time.time() * 1000)),
        ex=ttl,
    )


class AuthService:
    """Orquestra login e rotação de tokens com contexto RLS."""

    def __init__(self, session: AsyncSession, redis: Redis) -> None:
        self.session = session
        self.redis = redis

    async def login(self, *, tenant_slug: str, email: str, password: str) -> TokenPair:
        tenant_id = await self._resolve_tenant(tenant_slug)
        if tenant_id is None:
            verify_dummy_password(password)
            raise InvalidCredentialsError

        await set_tenant_context(self.session, tenant_id)
        user = await self.session.scalar(
            select(User).where(User.email == email.strip().lower())
        )
        if user is None or not user.is_active:
            verify_dummy_password(password)
            raise InvalidCredentialsError
        if not verify_password(password, user.hashed_password):
            raise InvalidCredentialsError

        return await self._issue_pair(user)

    async def refresh(self, refresh_token: str) -> TokenPair:
        try:
            payload = decode_token(refresh_token, expected_type=TokenType.REFRESH)
        except InvalidTokenError as exc:
            raise InvalidRefreshTokenError from exc

        revoked_at = await self.redis.get(
            revoked_at_key(payload.tenant_id, payload.user_id)
        )
        if revoked_at is not None and payload.issued_at_ms < int(revoked_at):
            raise InvalidRefreshTokenError

        token_key = refresh_key(payload.tenant_id, payload.jti)
        reuse_key = refresh_reuse_key(payload.tenant_id, payload.jti)
        claim = await cast(
            Awaitable[list[Any]],
            self.redis.eval(
                _REFRESH_CLAIM_SCRIPT,
                2,
                token_key,
                reuse_key,
                _REFRESH_PROCESSING,
                str(_REFRESH_PROCESSING_TTL_SECONDS),
            ),
        )
        status = int(claim[0])
        value = claim[1] if len(claim) > 1 else None

        if status == 0:
            # Reuso fora da janela de tolerância: revoga todas as sessões.
            await revoke_all_sessions(
                self.redis,
                tenant_id=payload.tenant_id,
                user_id=payload.user_id,
            )
            raise InvalidRefreshTokenError

        if status == 2:
            text = value.decode("utf-8") if isinstance(value, bytes) else str(value)
            if text != _REFRESH_PROCESSING:
                try:
                    grace_pair = TokenPair.model_validate_json(text)
                except ValueError:
                    pass
                else:
                    validated = await self._validate_grace_pair(grace_pair)
                    if validated is not None:
                        return validated
                    raise InvalidRefreshTokenError
            waited = await self._wait_for_reuse_pair(reuse_key)
            if waited is None:
                raise InvalidRefreshTokenError
            validated = await self._validate_grace_pair(waited)
            if validated is None:
                raise InvalidRefreshTokenError
            return validated

        stored_user_id = value.decode("utf-8") if isinstance(value, bytes) else str(value)
        if stored_user_id != str(payload.user_id):
            await revoke_all_sessions(
                self.redis,
                tenant_id=payload.tenant_id,
                user_id=payload.user_id,
            )
            raise InvalidRefreshTokenError

        await set_tenant_context(self.session, payload.tenant_id)
        user = await self.session.get(User, payload.user_id)
        if user is None or not user.is_active:
            raise InvalidRefreshTokenError

        pair = await self._issue_pair(user)
        grace = settings.jwt_refresh_reuse_grace_seconds
        if grace > 0:
            await self.redis.set(
                reuse_key,
                pair.model_dump_json(),
                ex=grace,
            )
        else:
            await self.redis.delete(reuse_key)
        return pair

    async def _validate_grace_pair(self, pair: TokenPair) -> TokenPair | None:
        """Só devolve o par da janela se o refresh novo ainda estiver ativo."""
        try:
            payload = decode_token(
                pair.refresh_token,
                expected_type=TokenType.REFRESH,
            )
        except InvalidTokenError:
            return None
        stored = await self.redis.get(refresh_key(payload.tenant_id, payload.jti))
        if stored is None:
            return None
        stored_user_id = (
            stored.decode("utf-8") if isinstance(stored, bytes) else str(stored)
        )
        return pair if stored_user_id == str(payload.user_id) else None

    async def _wait_for_reuse_pair(self, key: str) -> TokenPair | None:
        """Aguarda a outra requisição concluir a rotação e devolve o mesmo par."""
        for _ in range(_REFRESH_WAIT_ATTEMPTS):
            await asyncio.sleep(_REFRESH_WAIT_INTERVAL_SECONDS)
            raw = await self.redis.get(key)
            if raw is None:
                return None
            text = raw.decode("utf-8") if isinstance(raw, bytes) else str(raw)
            if text == _REFRESH_PROCESSING:
                continue
            try:
                return TokenPair.model_validate_json(text)
            except ValueError:
                return None
        return None

    async def _resolve_tenant(self, slug: str) -> UUID | None:
        value = await self.session.scalar(
            text("SELECT public.resolve_tenant_id_by_slug(:slug)"),
            {"slug": slug.strip().lower()},
        )
        if value is None:
            return None
        return uuid.UUID(str(value))

    async def _issue_pair(self, user: User) -> TokenPair:
        access_token, _, _ = create_access_token(user.id, user.tenant_id, user.role)
        refresh_token, refresh_jti, _ = create_refresh_token(
            user.id,
            user.tenant_id,
            user.role,
        )
        ttl = settings.jwt_refresh_token_expire_days * 24 * 60 * 60
        await self.redis.set(
            refresh_key(user.tenant_id, refresh_jti),
            str(user.id),
            ex=ttl,
        )
        return TokenPair(
            access_token=access_token,
            refresh_token=refresh_token,
            expires_in=settings.jwt_access_token_expire_minutes * 60,
        )

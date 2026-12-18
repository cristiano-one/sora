#!/usr/bin/env python3
# ==============================================================================
# Sora — Sanitiza PII da base para homologação / dev
# ==============================================================================
# Anonimiza nomes, telefones, e-mails, endereços, notas clínicas, conversas de
# IA, auditoria e conexões WhatsApp. Remove segredos (chaves de IA, tokens).
# Destrutivo: roda numa transação e exige --yes.
#
# Conexão: usa MIGRATION_DATABASE_URL (role owner, ignora RLS) — obrigatório
# para alcançar TODOS os tenants. Fallback: DATABASE_URL. Ex.:
#
#   # dentro do container da API (tem asyncpg + o DATABASE_URL já no ambiente):
#   docker compose exec -T api python - < infra/scripts/sanitize-db.py --yes
#
#   # no host (com o venv do repo e o .env exportado):
#   set -a; source .env; set +a
#   services/api/.venv/bin/python infra/scripts/sanitize-db.py --yes
#
# Senha de homologação (todos os usuários): Sora@Homolog123
# ==============================================================================

import asyncio
import os
import sys

import asyncpg

# Hash Argon2id de "Sora@Homolog123" (não é segredo; gerado com o pwdlib do app).
_HOMOLOG_PASSWORD_HASH = (
    "$argon2id$v=19$m=65536,t=3,p=4$DDns9gRQksdoqCSYPpUDkA"
    "$+hBKCrke5bYVLRC3pxKj8u3YTioPoGRoIS/jFBHfTtY"
)


def _dsn() -> str:
    raw = os.environ.get("MIGRATION_DATABASE_URL") or os.environ.get("DATABASE_URL")
    if not raw:
        print("ERRO: defina MIGRATION_DATABASE_URL (ou DATABASE_URL).", file=sys.stderr)
        sys.exit(2)
    # asyncpg espera 'postgresql://...', sem o driver SQLAlchemy no esquema.
    return raw.replace("postgresql+asyncpg://", "postgresql://").replace(
        "postgresql+psycopg://", "postgresql://"
    )


# Cada operação: (rótulo, SQL, params). SQL usa $1 para o hash fixo de senha.
_OPERATIONS = [
    # --- Clientes -----------------------------------------------------------
    (
        "clients (nome/telefone/email/endereço/notas)",
        """
        UPDATE clients c
        SET full_name = 'Cliente ' || r.rn,
            phone = '1199999' || lpad((r.rn % 10000)::text, 4, '0'),
            email = 'cliente' || r.rn || '@sora.test',
            birth_date = NULL,
            address_zip = NULL,
            address_street = NULL,
            address_number = NULL,
            address_complement = NULL,
            address_neighborhood = NULL,
            address_city = NULL,
            address_state = NULL,
            notes_encrypted = NULL
        FROM (
            SELECT id, row_number() OVER (PARTITION BY tenant_id ORDER BY created_at) AS rn
            FROM clients
        ) r
        WHERE c.id = r.id
        """,
        None,
    ),
    # --- Usuários (e-mail único por tenant preservado; senha resetada) -------
    (
        "users (nome/email/senha de homologação)",
        """
        UPDATE users u
        SET full_name = 'Usuario ' || r.rn,
            email = 'usuario' || r.rn || '@sora.test',
            hashed_password = $1
        FROM (
            SELECT id, row_number() OVER (PARTITION BY tenant_id ORDER BY created_at) AS rn
            FROM users
        ) r
        WHERE u.id = r.id
        """,
        [_HOMOLOG_PASSWORD_HASH],
    ),
    # --- Tenants (nome/empresa e slug) --------------------------------------
    (
        "tenants (nome e slug)",
        """
        UPDATE tenants t
        SET name = 'Clinica Demo ' || r.rn,
            slug = 'clinica-' || replace(t.id::text, '-', '')
        FROM (
            SELECT id, row_number() OVER (ORDER BY created_at) AS rn
            FROM tenants
        ) r
        WHERE t.id = r.id
        """,
        None,
    ),
    # --- Configurações do tenant (textos livres + e-mail fiscal + chave IA) --
    (
        "tenant_settings (textos do agente, fiscal e chave de IA)",
        """
        UPDATE tenant_settings
        SET agent_welcome_message = NULL,
            agent_knowledge = NULL,
            agent_cancellation_policy = NULL,
            agent_address_info = NULL,
            agent_upsell = NULL,
            fiscal_email = 'fiscal@' || replace(tenant_id::text, '-', '') || '.sora.test',
            fiscal_municipality = NULL,
            ai_api_key_encrypted = NULL
        """,
        None,
    ),
    # --- Prontuário (notas clínicas e anexos são PII: apagados) ---------------
    (
        "medical_record_attachments (apagados — metadados dos arquivos)",
        "DELETE FROM medical_record_attachments",
        None,
    ),
    (
        "medical_records (apagados — notas clínicas são PII)",
        "DELETE FROM medical_records",
        None,
    ),
    # --- Agendamentos (nome informado e notas) -------------------------------
    (
        "appointments (client_name e notas)",
        "UPDATE appointments SET client_name = NULL, notes = NULL",
        None,
    ),
    # --- Notas cifradas dos eventos de score ---------------------------------
    (
        "client_score_events (notas)",
        "UPDATE client_score_events SET notes_encrypted = NULL",
        None,
    ),
    # --- LGPD (IP do consentimento) ------------------------------------------
    (
        "lgpd_consents (ip_address)",
        "UPDATE lgpd_consents SET ip_address = NULL",
        None,
    ),
    # --- Conversas da SORA IA (apagadas: conteúdo = PII) ---------------------
    (
        "ai_messages (apagadas)",
        "DELETE FROM ai_messages",
        None,
    ),
    (
        "ai_conversations (apagadas)",
        "DELETE FROM ai_conversations",
        None,
    ),
    # --- Auditoria (apagada: IP, ator e details JSONB) -----------------------
    (
        "audit_logs (apagados)",
        "DELETE FROM audit_logs",
        None,
    ),
    # --- WhatsApp (conexões apagadas: tokens e números da clínica) -----------
    (
        "tenant_whatsapp_accounts (apagadas)",
        "DELETE FROM tenant_whatsapp_accounts",
        None,
    ),
    # --- Textos livres financeiros (podem conter nome de cliente) ------------
    (
        "financial_entries (description)",
        "UPDATE financial_entries SET description = 'Lancamento ' || replace(id::text, '-', '')",
        None,
    ),
    (
        "payroll_entries (description)",
        "UPDATE payroll_entries SET description = 'Lancamento ' || replace(id::text, '-', '')",
        None,
    ),
    (
        "sale_items (description)",
        "UPDATE sale_items SET description = 'Item ' || replace(id::text, '-', '')",
        None,
    ),
    (
        "sales (notes)",
        "UPDATE sales SET notes = NULL",
        None,
    ),
]


async def main() -> None:
    if "--yes" not in sys.argv[1:]:
        print(
            "Isto ANONIMIZA/APAGA dados da base de forma destrutiva.\n"
            "Rode com --yes para confirmar.",
            file=sys.stderr,
        )
        sys.exit(1)

    conn = await asyncpg.connect(_dsn())
    try:
        async with conn.transaction():
            for label, sql, params in _OPERATIONS:
                status = await conn.execute(sql, *(params or []))
                print(f"  {label}: {status}")
    finally:
        await conn.close()

    print("\nSanitização concluída.")
    print("Login de homologação: qualquer usuário com a senha Sora@Homolog123.")
    print(
        "Não sanitizado (residual): valores monetários, datas, ids e o hash de "
        "senha de homologação. Os arquivos do storage NÃO são copiados no fluxo "
        "de homologação (use --db-only no backup-to-local)."
    )


if __name__ == "__main__":
    asyncio.run(main())

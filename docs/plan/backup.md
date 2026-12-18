# Backup e Restore — Sora Studio

> Estratégia de backup **100% dos dados** (base PostgreSQL + storage S3/MinIO +
> configurações/segredos), com cópia offsite criptografada, retenção e teste de
> restore. Inspirado no modelo `amberfy-infra` (restic + healthchecks).

---

## 1. Objetivos e garantias

| Requisito | Como é atendido |
| :--- | :--- |
| Base completa (todos os tenants, via RLS) | `pg_dump -Fc` como `POSTGRES_USER` (superuser) captura 100% das tabelas, ignorando RLS |
| Prontuários/anexos (storage) | `rclone sync` do bucket S3/MinIO para um snapshot local que entra no restic |
| Configurações e segredos | `.env`, `infra/compose` e `infra/postgres/init` também entram no snapshot restic |
| Cópia offsite criptografada | restic → S3-compatible (R2/Linode/B2/AWS/MinIO), criptografia AES-256 |
| Retenção | `--keep-daily 7 --keep-weekly 4 --keep-monthly 6` |
| Integridade | `pg_restore --list` valida o dump; `restic check` semanal |
| Restore validado | `test-restore.sh` restaura num PostgreSQL efêmero e confere contagens |

**RPO:** 24h (dump diário às 03:15). **RTO:** minutos a horas (depende do tamanho
do dump/storage e do cenário — ver §6).

> ⚠️ **A base usa criptografia de coluna** (`ENCRYPTION_KEY` no `.env`). Um dump
> sem o `.env` é **inutilizável** — por isso o `.env` é incluído (criptografado)
> no snapshot restic. Nunca faça backup só do dump e esqueça os segredos.

---

## 2. Arquivos

| Arquivo | Papel |
| :--- | :--- |
| `infra/scripts/backup.sh` | Orquestra: dump + storage + restic + retenção + check + alerta |
| `infra/scripts/backup-postgres.sh` | Primitive de dump **só da base** (mantido para uso manual) |
| `infra/scripts/backup-package.sh` | Gera pacote `.tar` portátil (base + storage + manifest) no servidor |
| `infra/scripts/backup-to-local.sh` | Baixa o pacote para a máquina local via SSH com SHA-256 |
| `infra/scripts/restore-package.sh` | Restaura um pacote `.tar` no servidor (opcional `--neutralize`) |
| `infra/scripts/restore-from-local.sh` | Envia um pacote local e restaura no nó via SSH |
| `infra/scripts/sanitize-db.py` | Anonimiza/apaga PII para homologação (nome, contato, notas, chat, auditoria) |
| `infra/scripts/restore.sh` | Restore guiado **in-place** a partir do restic |
| `infra/scripts/test-restore.sh` | Teste mensal: restaura o dump num PG efêmero e valida |
| `infra/scripts/restic-env.example` | Template de `/root/.restic-env` (NUNCA comitar com valores reais) |
| `infra/scripts/common.sh` | Helpers compartilhados (`compose`, `env_get`, `rclone_src_env`, `log`, `die`) |

---

## 3. Segredos e privilégios

### `/root/.restic-env` (chmod 600, fora do alcance do usuário de deploy)

```bash
export RESTIC_REPOSITORY="s3:https://<endpoint>/<bucket>/sora-backups"
export RESTIC_PASSWORD="..."          # exclusiva deste repositório
export AWS_ACCESS_KEY_ID="..."        # gravação no bucket de backup
export AWS_SECRET_ACCESS_KEY="..."
```

- O `RESTIC_PASSWORD` **não** é o mesmo do `.env` do app; é só do repositório de backup.
- Rodar como root (`sudo -i`) é obrigatório: o script lê `/root/.restic-env` e
  precisa do Docker. Mantém o segredo longe do usuário de deploy (mesma tese do amberfy).

### `.env` (app)

Ganhou `BACKUP_HEALTHCHECK_URL` (healthchecks.io, opcional) e mantém
`BACKUP_WEBHOOK_ALERT_URL` (Slack/Discord/HTTP) para alerta de falha.

---

## 4. Instalação

O `bootstrap-server.sh` já:

1. Instala `restic` e `rclone`.
2. Instala o cron diário **03:15** apontando para `backup.sh`.
3. Copia `restic-env.example` → `/root/.restic-env` (chmod 600) para você preencher.

Passos manuais pós-bootstrap:

```bash
# 1. Preencha o repositório e a senha
sudo nano /root/.restic-env

# 2. Inicialize o repositório (uma única vez)
source /root/.restic-env
restic init

# 3. Valide um backup manual
sudo -i /opt/sora/infra/scripts/backup.sh

# 4. (opcional) configure o healthchecks.io
#    BACKUP_HEALTHCHECK_URL=https://hc-ping.com/<uuid> no /opt/sora/.env
```

> **Backup que nunca foi restaurado não é backup.** Agende o teste mensal:
>
> ```cron
> 5 4 1-7 * *  [ "$(date +\%u)" = 7 ] && /opt/sora/infra/scripts/test-restore.sh >> /var/log/sora-test-restore.log 2>&1
> ```
>
> (o guard `%u = 7` faz o teste cair no 1º domingo do mês — dia-do-mês e
> dia-da-semana no cron são OR, não AND).

---

## 5. Operação

### Backup manual

```bash
sudo -i /opt/sora/infra/scripts/backup.sh
```

O que faz, em ordem:

1. `backup-postgres.sh` → `backups/postgres/sora-<ts>.dump` (validado, retenção local 7d).
2. `rclone sync` do bucket de storage → `backups/storage-snapshot/` (incremental).
3. `restic backup` do dump + storage + `.env` + `infra/compose` + `infra/postgres/init`.
4. `restic forget` (retenção) e `restic check` aos domingos.
5. Ping de sucesso no healthchecks; falha gera webhook + ping `fail`.

### Backup sob demanda (para a sua máquina)

Roda no **seu computador**, não no servidor:

```bash
./infra/scripts/backup-to-local.sh prod-1                # base + storage
./infra/scripts/backup-to-local.sh prod-1 --db-only      # só a base
./infra/scripts/backup-to-local.sh prod-1 --no-verify    # pula a conferência
```

- Gera o pacote no nó via `backup-package.sh` (`.tar` com `sora-<ts>.dump`,
  `storage-snapshot/` e `MANIFEST.txt`).
- Baixa por `rsync --partial --inplace` (retoma após queda) e confere tamanho +
  SHA-256 contra o que o nó reportou.
- O pacote **não** inclui o `.env` (segredos) — para DR completo use o restic.
- `backup-package.sh` roda como usuário de deploy (sem root); o storage usa as
  credenciais `STORAGE_*` do `.env` do próprio servidor.

### Restaurar em outra instância (homologação)

Fluxo típico para popular homolog com dados de produção **anonimizados**:

```bash
./infra/scripts/backup-to-local.sh prod-1 --db-only          # baixa só a base
./infra/scripts/restore-from-local.sh homolog --neutralize   # restaura + anonimiza
```

- `restore-from-local.sh` envia o `.tar` por `rsync` e dispara o
  `restore-package.sh` no nó de destino.
- `--neutralize` roda o `sanitize-db.py` após o restore, anonimizando/apagando:
  nomes, telefones, e-mails, endereços, notas clínicas, conversas da IA,
  auditoria e conexões WhatsApp. Todos os usuários passam a logar com a senha
  `Sora@Homolog123`.
- O `sanitize-db.py` conecta como owner (`MIGRATION_DATABASE_URL`) para alcançar
  todos os tenants, roda em transação e exige `--yes`.

### Restore in-place (mesmo servidor, voltar no tempo)

```bash
sudo -i /opt/sora/infra/scripts/restore.sh            # último snapshot
sudo -i /opt/sora/infra/scripts/restore.sh <snapshot> # snapshot específico
```

O script lista os snapshots, pede confirmação (`RESTAURAR`), faz **dump de
segurança** do estado atual, para os serviços de aplicação, recria a base,
restaura o storage e sobe tudo de volta.

### Teste de restore (sem tocar em produção)

```bash
sudo -i /opt/sora/infra/scripts/test-restore.sh
```

Baixa o último dump do restic, restaura num PostgreSQL efêmero e valida
contagens de `tenants`, `users` e `clients`.

---

## 6. Disaster recovery (servidor inteiro perdido)

1. Provisionar servidor novo: `bootstrap-server.sh` (gera `.env` novo).
2. Copiar `/root/.restic-env` do cofre para o novo servidor (`chmod 600`).
3. Baixar o snapshot:

   ```bash
   source /root/.restic-env
   restic restore latest --target /tmp/sora-restore
   ```

4. Recuperar o `.env` antigo e o dump:

   ```bash
   cp /tmp/sora-restore/opt/sora/.env /opt/sora/.env   # ajuste o caminho real
   ```

5. Subir a stack (`deploy.sh` ou Portainer) e restaurar a base via `restore.sh`
   (ou manualmente com `pg_restore`).
6. Restaurar o storage (`rclone sync` do snapshot para o bucket).
7. Validar: login, um prontuário com anexo, uma agenda.

> Atualize as integrações externas: webhooks do WhatsApp/Pix, DNS, certificados,
> `NEXT_PUBLIC_*` (rebuild do web se o domínio mudar).

---

## 7. Riscos e evolução futura

- **RPO 24h**: um `pg_dump` noturno perde até 1 dia. Para PITR (point-in-time),
  é preciso WAL archiving + `pg_basebackup` (postgres `wal_level=replica`,
  `archive_command` apontando para o restic/S3). Fica como evolução.
- **Consistência do storage vs. base**: a base e o bucket são copiados em
  momentos diferentes (janela de segundos). Anexo criado entre o dump e o
  `rclone sync` pode ficar órfão no snapshot do storage (janela pequena, aceita).
- **Storage em `local` (disco do container)**: `backup.sh` avisa e não copia.
  Nesse modo o storage vive no volume da API e precisa de outro caminho de backup.
- **Versões de `restic`/`rclone`**: o apt pode trazer versões antigas; para
  produção considere fixar versões via release oficial (documentado no bootstrap).

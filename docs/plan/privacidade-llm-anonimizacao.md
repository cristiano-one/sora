# Arquitetura de Privacidade e Pseudonimização para Qualquer LLM

> **Status (16/12/2026):** Fases 1–4 implementadas em
> `services/api/app/modules/ai/privacy.py` e integradas ao WhatsApp, Central de
> Comando e transcrição, com testes unitários e de integração. NER spaCy (Fase 5)
> permanece opcional e desligado por padrão (`AI_PRIVACY_NER_MODE=off`).

> Referência arquitetural para ocultar dados pessoais e sensíveis antes de
> enviar prompts ou resultados de ferramentas a **qualquer modelo e provedor**
> (Groq, OpenAI, Anthropic, Google, Azure, Bedrock ou local).
>
> Baseado na análise do documento
> `docs/guia-privacidade-groq-anonimizacao-python.pdf` e adaptado à arquitetura
> multi-tenant Zero-Leak da Sora Studio.

---

## 1. Veredito Técnico: É o que há de mais moderno no mercado?

**O padrão arquitetural do PDF está correto e é o padrão moderno de produção em
SaaS B2B.** No mercado de AI Security e LLMOps (2025–2026), ele é conhecido como
**LLM Privacy Gateway / Reversible Pseudonymization Proxy** (ou *PII Vault +
Tokenization Gateway*), usado por plataformas como Microsoft Presidio,
Lakera Guard, Nightfall, Private AI, Skyflow e gateways corporativos (Kong AI,
LiteLLM, Cloudflare AI Gateway).

Porém, **a implementação de código exemplificada no PDF (`re` + `spaCy
pt_core_news_sm` síncrono + `dict` em memória) é um protótipo didático**, não o
estado da arte para produção multi-tenant.

### 1.1. O que o PDF acerta

1. **Independência de provedor:** mascarar no backend antes da chamada HTTP
   protege os dados independentemente de o modelo rodar na Groq, OpenAI,
   Anthropic, Google ou local.
2. **Coleta estruturada fora do prompt (melhor prática):** quando o sistema
   precisa de Nome, CPF, Telefone ou Cartão para cadastro/pagamento, o dado
   deve ir por formulário/link seguro direto para a API, sem passar pelo LLM.
   Na Sora, o **link mágico de agendamento** (`/public/{slug}?t=...`) já segue
   exatamente esse princípio.
3. **Cofre temporário em Redis com TTL curto:** nunca persistir o mapa
   `[TOKEN] -> valor_real` em tabela permanente ou log.
4. **Higiene de logs e observabilidade:** não logar `request.body`, prompt bruto
   nem resposta antes do mascaramento.
5. **Defesa em profundidade com ZDR + DPA:** combinar controles técnicos
   (mascaramento) com controles contratuais/configuração do provedor (Zero Data
   Retention e DPA para LGPD).

### 1.2. O que evoluiu no mercado além do exemplo do PDF

| Aspecto | Exemplo do PDF | Estado da Arte em Produção (Sora) |
| :--- | :--- | :--- |
| **Classificação jurídica (LGPD)** | Chama de "anonimização" | É **pseudonimização reversível** (Art. 13, §4º da LGPD). Continua sendo dado pessoal sob controle do sistema, mas reduz drasticamente exposição no operador externo |
| **Detecção de nomes** | `spaCy pt_core_news_sm` em toda mensagem | **Pipeline híbrido em 3 camadas:** (1) dicionário exato/fuzzy do tenant no banco, (2) regex + validação algorítmica (dígitos verificadores de CPF/CNPJ/cartão), (3) NER opcional fora do event loop |
| **Agentes com Tools (`PydanticAI`)** | Só mascara a mensagem do usuário e restaura a resposta final | **Intercepta 4 fronteiras:** entrada do usuário, parâmetros de tool call, retorno das tools para o modelo e resposta final |
| **Histórico de conversa** | Não aborda `message_history` | **Histórico do modelo fica sempre tokenizado.** Se o histórico tiver texto real, o turno 2 reenvia o dado sem máscara |
| **Formato do token** | `[NOME_1]`, `[CPF_2]` | **Tokens tipados, determinísticos por sessão e resistentes a alucinação:** `<<PESSOA_1>>`, `<<CPF_1>>`, `<<TEL_1>>` + validador que rejeita tokens inventados/corrompidos |
| **Armazenamento no cofre** | `dict` ou Redis em texto puro | **Redis prefixado por tenant + criptografia Fernet (`ENCRYPTION_KEY`) + TTL renovável curto** |
| **Concorrência em FastAPI** | `nlp(texto)` síncrono na rota | Regex/dicionário em memória (< 5 ms); se NER estiver ativo, roda em `to_thread` ou worker dedicado |
| **Áudio / Voz (Whisper)** | Não aborda | Áudio bruto **não pode** ser mascarado antes de um STT em nuvem. Exige política explícita: STT sem envio de histórico, redação imediata da transcrição, ou STT local/isolado para clínicas de saúde |

---

## 2. Impacto de Performance e Escala (Muitas Clínicas)

### 2.1. Latência por requisição

| Operação | Tempo típico | Impacto |
| :--- | :--- | :--- |
| Regex + validação CPF/CNPJ/telefone/e-mail/CEP/chave Pix | **0,3 a 2 ms** | Desprezível |
| Match de entidades conhecidas do tenant (cliente atual + profissionais + candidatos da busca) | **1 a 4 ms** | Desprezível |
| Redis `GET`/`SET` do cofre cifrado (Fernet) | **1 a 3 ms** | Desprezível |
| Restauração e validação de tokens na saída | **< 1 ms** | Desprezível |
| **Total do modo recomendado (Determinístico + Cofre)** | **3 a 10 ms** | **< 2% do tempo de uma chamada LLM (300–900 ms)** |
| `spaCy pt_core_news_sm` em CPU (se ativado) | **15 a 45 ms** | Baixo até ~50 msg/s; exige `to_thread` |
| Presidio + transformer grande | **80 a 300 ms** | Não recomendado no caminho síncrono |

### 2.2. Capacidade com muitas clínicas

- **1.000 clínicas ativas** × 100 mensagens/dia = 100.000 mensagens/dia
  (~1,15 msg/s médio; ~15–25 msg/s em horário de pico).
- Com o **modo determinístico + dicionário do tenant** (~5 ms de CPU), 25 msg/s
  consomem **~0,12 vCPU** e menos de **20 MB de Redis** para milhares de cofres
  simultâneos.
- Com **5.000 clínicas**, o gargalo **não será a anonimização**; será a espera
  de rede das chamadas HTTP ao provedor de IA e o limite de ~5 segundos do
  webhook da Meta. Por isso o plano separa o gateway de privacidade (rápido,
  síncrono) da fila assíncrona de webhooks para alta escala.

---

## 3. Como Isso se Encaixa no Cenário Atual da Sora Studio

Hoje a Sora possui **três pontos** que falam com modelos externos:

1. **Atendimento WhatsApp (`services/api/app/modules/ai/llm.py`):**
   - `compose_reply()` envia `user_text` e `base_reply` para `chat_completion`.
   - Já protege `{{BOOKING_LINK}}` e valida URLs/preços contra alucinação.
   - **Gap atual:** se o cliente escrever nome, CPF, telefone, e-mail, endereço
     ou dado clínico no texto livre do WhatsApp, esse texto vai em `user_text`
     para o provedor.

2. **Central de Comando por Texto/Voz (`services/api/app/modules/ai/agent.py` e
   `commands.py`):**
   - Usa `PydanticAI` com `build_chat_model()` (`providers.py`).
   - Já impede que `tenant_id`, `user_id` e `role` venham do LLM (`AgentDeps`).
   - Já mascara telefone para `COLLABORATOR`.
   - **Gap atual:** o comando digitado pelo gestor/colaborador, os retornos das
     tools (`consultar_cliente`, `consultar_agenda`, `propor_agendamento`, etc.)
     e o `message_history` salvo no Redis contêm nomes reais de clientes,
     telefones (para `OWNER`/`ADMIN`) e observações do comando.

3. **Transcrição de Voz (`services/api/app/modules/ai/transcription.py`):**
   - Envia bytes de áudio para Whisper (`transcribe_audio`) e devolve o texto
     para a interface antes de executar `/ai/command`.
   - **Gap atual:** o texto transcrito retorna sem passar por redação prévia, e
     não há aviso na UI sobre o áudio bruto trafegar no provedor de STT.

---

## 4. Arquitetura Proposta: `ModelPrivacyGateway` (Agnóstico de Modelo)

```text
                  ┌──────────────────────────────────────────┐
                  │         Entrada (WhatsApp / App)         │
                  └────────────────────┬─────────────────────┘
                                       │ texto real (dentro da Sora)
                                       ▼
┌──────────────────────────────────────────────────────────────────────────┐
│                     ModelPrivacyGateway (Sora API)                       │
│                                                                          │
│  1. Carrega/Cria PiiVault no Redis:                                      │
│     key = tenant:{tenant_id}:ai:pii_vault:{scope}:{session_id}           │
│     valor = JSON cifrado com ENCRYPTION_KEY (TTL 900s)                   │
│                                                                          │
│  2. Redige entrada (Known Entities do Tenant + Regex Validado + NER opt) │
│     "Maria Silva, CPF 123.456.789-00" -> "<<PESSOA_1>>, CPF <<CPF_1>>"   │
│                                                                          │
│  3. Nas Tools do PydanticAI:                                             │
│     - Tool recebe "<<PESSOA_1>>" -> resolve para valor/ID real no banco  │
│     - Resultado da tool com nomes/telefones -> sai tokenizado p/ o LLM   │
│     - DraftAction no Redis guarda o resumo real para confirmação humana  │
│                                                                          │
│  4. Recebe resposta do LLM (Groq / OpenAI / Anthropic / Google / Local)  │
│     - Valida tokens (nenhum token inventado, nenhum marcador quebrado)   │
│     - Restaura "<<PESSOA_1>>" -> "Maria Silva" apenas na saída interna   │
└───────────────────────────────────────┬──────────────────────────────────┘
                                        │
            ┌───────────────────────────┴───────────────────────────┐
            ▼                                                       ▼
┌───────────────────────────────┐                     ┌─────────────────────────────┐
│ Provedor LLM (Qualquer)       │                     │ Banco / Cliente / UI Sora   │
│ Só vê <<PESSOA_1>>, <<CPF_1>> │                     │ Vê dados reais com RLS/RBAC │
└───────────────────────────────┘                     └─────────────────────────────┘
```

### 4.1. O que NUNCA sai para o modelo

| Categoria | Exemplo | Tratamento |
| :--- | :--- | :--- |
| **CPF / CNPJ** | `123.456.789-00` | Substituído por `<<CPF_1>>` / `<<CNPJ_1>>` (com validação de dígito verificador para evitar falso positivo em números comuns) |
| **Telefone** | `(11) 99999-8888` | Substituído por `<<TEL_1>>` |
| **E-mail** | `maria@email.com` | Substituído por `<<EMAIL_1>>` |
| **Nome de cliente** | `Maria Costa` | Substituído por `<<CLIENTE_1>>` ou `<<PESSOA_1>>` |
| **Nome de profissional** | `Dra. Ana` | Configurável: pode ser tokenizado como `<<PROFISSIONAL_1>>` |
| **Endereço / CEP** | `01310-100`, `Av. Paulista, 1000` | Substituído por `<<CEP_1>>`, `<<ENDERECO_1>>` |
| **Chave Pix / Cartão / NF-e** | 44 dígitos, 16 dígitos Luhn | Substituído por `<<DOC_1>>`, `<<CARTAO_1>>` |
| **Links mágicos / check-in** | `https://.../public/demo?t=...` | Substituído por `{{BOOKING_LINK}}` / `{{CHECKIN_LINK}}` |
| **Prontuário, notas clínicas, score e `notes_encrypted`** | Evolução clínica, alergias privadas, score | **Bloqueio estrutural:** nenhuma tool de LLM lê `MedicalRecord` ou `Client.notes_encrypted` |

### 4.2. O que PODE ir para o modelo

- Intenções, datas, dias da semana, horários (`15:00`, `27/11/2026`).
- Nomes e preços públicos de serviços/pacotes do catálogo (`Corte`, `R$ 120,00`).
- Quantidades, totais agregados de DRE/fluxo de caixa sem PII de clientes.
- Status de agendamento (`confirmado`, `aguardando sinal`).
- Tokens sintéticos (`<<CLIENTE_1>>`, `<<PROFISSIONAL_1>>`, `<<TEL_1>>`).

---

## 5. Estratégia de Detecção em 3 Camadas (Sem Deixar Lento)

### Camada 1 — Entidades Conhecidas do Tenant (Rápida e Precisa, ~1–4 ms)
O ponto fraco do NLP genérico citado no PDF é errar nomes brasileiros incomuns
ou apelidos. Mas, num SaaS de clínica/salão, **a maioria dos nomes já existe no
banco do tenant**:

- No WhatsApp: sabemos o telefone da conversa e, se o cliente já existir, seu
  `full_name`, `email` e `address_*`.
- Na Central de Comando: temos a lista de profissionais do tenant e os clientes
  retornados pelas buscas (`_find_clients`) ou citados na agenda do dia.
- Além disso, aplicamos heurísticas contextuais brasileiras de baixíssimo custo
  para novos clientes em chat: padrões como
  `meu nome é X`, `sou o/a X`, `aqui é X`, `agendar para X`, `cliente X`.

### Camada 2 — Regex + Validação Algorítmica (~0,5–2 ms)
- **CPF / CNPJ:** regex + cálculo dos 2 dígitos verificadores (evita mascarar
  protocolos ou números aleatórios).
- **Cartão:** regex 13–19 dígitos + algoritmo de Luhn.
- **Telefone BR:** DDI `+55` opcional + DDD válido + 8 ou 9 dígitos.
- **E-mail, CEP, chave NF-e (44 dígitos), URLs com token.**

### Camada 3 — NER Local Opcional (`spaCy` / ONNX) (~15–45 ms, `to_thread`)
- Desligado ou em modo `hybrid` por padrão (`AI_PRIVACY_NER_MODE=off|hybrid|spacy`).
- Quando `hybrid`, só roda se a mensagem tiver palavras capitalizadas candidatas
  que não bateram na Camada 1 e o texto tiver tamanho curto/médio (ex.: <= 1.000
  caracteres).
- Sempre executado via `asyncio.to_thread` para **nunca bloquear o event loop
  do FastAPI**.

---

## 6. Como Funciona com Qualquer Modelo e com Tools (`PydanticAI`)

Para funcionar com **Groq, OpenAI, Anthropic, Google ou Ollama**, a camada não
pode depender de recursos proprietários de um provedor. Ela atua em dois pontos
universais:

### 6.1. Ponto Universal 1 — `ChatCompletion` / Reescrita (`llm.py`)
1. `vault = await PiiVault.load(redis, tenant_id=..., scope="wa", session_id=conversation_id)`
2. `safe_user = vault.redact(user_text, known_entities=...)`
3. `safe_base = vault.redact(prompt_base, known_entities=...)`
4. Chama qualquer provedor (`chat_completion` ou `ChatModelProvider`).
5. `restored = vault.restore_and_validate(candidate)`
6. Se `restored` contiver qualquer `<<...>>` órfão/inventado ou falhar em
   `_safe_reply`, descarta a saída do modelo e usa a resposta determinística.
7. Persiste o cofre cifrado no Redis com TTL de 15 minutos.

### 6.2. Ponto Universal 2 — Agente com Tools (`agent.py` + `providers.py`)
No `PydanticAI`, o modelo faz múltiplas idas e vindas (`user -> model -> tool ->
model -> final`). Se só mascararmos a entrada inicial, as tools devolveriam
nomes reais no passo 2. Por isso:

1. **`AgentDeps` recebe `pii_vault: PiiVault`.**
2. **Entrada do comando (`run_command_agent`):**
   - Antes de `agent.run`, `text` e `history_summary` passam por
     `deps.pii_vault.redact(...)`.
3. **Resolução dentro das tools (`_single_client`, `_find_clients`,
   `_resolve_professional`, `propor_agendamento`, etc.):**
   - Se o modelo chamar `consultar_cliente(termo="<<CLIENTE_1>>")` ou
     `propor_agendamento(cliente="<<CLIENTE_1>>", telefone="<<TEL_1>>")`, a tool
     chama `deps.pii_vault.unmask_input(termo)` **dentro do backend** antes de
     consultar o PostgreSQL.
4. **Saída das tools para o modelo:**
   - Toda string retornada por uma tool ao modelo passa por
     `deps.pii_vault.redact_known(output, entities=...)`.
   - Exemplo: o banco retorna `Maria Costa | (11) 98888-7777`; a tool devolve
     ao modelo `<<CLIENTE_1>> | <<TEL_1>>`.
5. **Rascunhos de confirmação (`DraftAction`) e Resposta Final:**
   - O `DraftAction.summary` salvo no Redis para o usuário humano confirmar é
     gravado **já restaurado** (e somente para o `user_id` dono do rascunho,
     respeitando o mascaramento de telefone para `COLLABORATOR`).
   - O texto final devolvido por `run_command_agent` passa por
     `deps.pii_vault.restore_and_validate(output)`.
   - O `message_history` salvo no Redis para o próximo turno permanece
     **tokenizado**, garantindo que o turno seguinte não reenvie PII ao modelo.

---

## 7. Plano de Implementação em Fases

### Fase 1 — Núcleo `PiiVault` e Redação Determinística (Prioridade Máxima)
**Arquivos a criar/alterar:**
- `services/api/app/modules/ai/privacy.py` (novo):
  - `PiiEntityType` (`PERSON`, `CLIENT`, `PROFESSIONAL`, `CPF`, `CNPJ`, `PHONE`,
    `EMAIL`, `ZIP`, `ADDRESS`, `CARD`, `ACCESS_KEY`).
  - `PiiVault` com serialização cifrada (`encrypt_text` / `decrypt_text`) no
    Redis usando `tenant_key(tenant_id, "ai", "pii", scope, session_id)` e TTL
    padrão de 900s (`ai_pii_vault_ttl_seconds`).
  - Validadores de dígito verificador de CPF/CNPJ e Luhn para cartão.
  - Heurísticas contextuais em PT-BR (`meu nome é`, `sou a`, `cliente`, etc.) +
    registro explícito de entidades conhecidas do banco.
  - `redact_text()`, `unmask_input()`, `restore_text()`,
    `has_unresolved_tokens()`.
- `services/api/app/core/config.py`:
  - `ai_privacy_enabled: bool = True`
  - `ai_privacy_ttl_seconds: int = 900`
  - `ai_privacy_ner_mode: str = "off"` (`off` | `hybrid` | `spacy`)

### Fase 2 — Blindagem do WhatsApp (`llm.py` e `service.py`)
**Arquivos a alterar:**
- `services/api/app/modules/ai/llm.py`:
  - Atualizar `_system_prompt()` instruindo o modelo a preservar tokens no
    formato `<<TIPO_N>>` exatamente como recebidos, da mesma forma que já faz
    com `{{BOOKING_LINK}}`.
  - Integrar `PiiVault` em `compose_reply()`, recebendo `redis`,
    `conversation_id` e entidades conhecidas do cliente da conversa.
  - Em `_safe_reply()`, rejeitar qualquer resposta que contenha `<<...>>` não
    restaurado ou token inexistente no cofre (fallback imediato para a resposta
    determinística).
- `services/api/app/modules/ai/service.py`:
  - Passar `redis`, `conversation.id` e `client` (se identificado) para
    `compose_reply()`.
  - Limpar o cofre da conversa em `close_conversation()`.

### Fase 3 — Blindagem da Central de Comando e Tools (`agent.py` e `commands.py`)
**Arquivos a alterar:**
- `services/api/app/modules/ai/agent.py`:
  - Adicionar `pii_vault: PiiVault` em `AgentDeps`.
  - Pré-registrar no cofre os nomes dos profissionais do tenant e do usuário
    logado.
  - Em `_find_clients`, `_single_client`, `propor_agendamento`,
    `propor_reagendamento`, `propor_cancelamento`, resolver tokens recebidos do
    LLM com `deps.pii_vault.unmask_input(...)` antes de consultar o banco.
  - Registrar cada `Client` retornado pelo banco no `pii_vault` e devolver ao
    LLM apenas os tokens (`<<CLIENTE_1>>`, `<<TEL_1>>`).
  - Restaurar o texto final antes de retornar ao controller, mantendo o
    `all_messages_json()` tokenizado no Redis.
- `services/api/app/modules/ai/commands.py`:
  - Carregar e salvar o `PiiVault` junto com a sessão de memória
    (`tenant:{tenant_id}:ai:command:pii:{user_id}`) e apagá-lo em
    `clear_command_memory()`.

### Fase 4 — Coleta Estruturada e Voz (Web + Mobile)
- **WhatsApp / Web Público:** manter dados cadastrais (nome completo, CPF de
  nota, pagamento Pix) sempre coletados nas páginas `/public/{slug}` e
  `/checkin/{slug}/{token}`, nunca pedindo CPF pelo chat da IA.
- **Transcrição de Voz (`transcription.py`):**
  - Aplicar `PiiVault.redact_text()` quando o texto transcrito for encaminhado a
    qualquer LLM subsequente (o usuário humano continua vendo o próprio texto
    no input para conferência antes de enviar).
  - Documentar no painel de configurações do agente a recomendação de ativar
    **Zero Data Retention (ZDR)** no console do provedor (Groq/OpenAI) e
    assinar o DPA.

### Fase 5 — NER Local Opcional (`spaCy`) para Nomes Fora do Banco
- Dependência opcional (`optional-dependencies.privacy = ["spacy>=3.8,<4"]`)
  para não pesar o container padrão quando `AI_PRIVACY_NER_MODE=off`.
- Carregamento singleton lazy de `pt_core_news_sm` e execução via
  `asyncio.to_thread` com limite de tamanho de texto.

---

## 8. Plano de Testes Obrigatórios (Zero-Leak)

1. **Unitários (`services/api/tests/test_ai_privacy.py`):**
   - Mascaramento e restauração de CPF (formatado, com espaços e só dígitos
     válidos), CNPJ, telefone, e-mail, CEP, cartão e nomes conhecidos.
   - Não mascarar números comuns que não são CPF/telefone (ex.: `R$ 120,00`,
     `60 minutos`, `2026-11-27`).
   - Consistência na mesma sessão: o mesmo CPF ou nome recebe o mesmo token
     `<<CPF_1>>` / `<<CLIENTE_1>>`.
   - Rejeição de token alucinado pelo LLM (`<<CLIENTE_99>>` -> fallback seguro).
2. **Integração e Segurança (`services/api/tests/integration/test_ai_privacy.py`):**
   - Spy no cliente HTTP / modelo de teste provando que o payload enviado ao
     LLM **não contém** o nome real, telefone, CPF ou e-mail do cliente tanto no
     WhatsApp (`/ai/whatsapp/simulate`) quanto na Central de Comando
     (`/ai/command`).
   - Prova de que a resposta devolvida ao usuário final e o `DraftAction`
     possuem os nomes reais restaurados.
   - **Isolamento Multi-Tenant:** o cofre do Tenant A no Redis nunca pode ser
     lido ou restaurado pelo Tenant B, e o valor bruto salvo no Redis está
     cifrado (não contém o CPF/nome em texto puro).
   - **Expiração e limpeza:** encerrar conversa ou limpar memória apaga a chave
     do cofre no Redis imediatamente.
   - **Benchmark de regressão:** 500 mensagens processadas em menos de 1s no
     modo determinístico (< 2 ms/msg em média).

# Guia de Configuração — WhatsApp Cloud API & Embedded Signup (Meta)

Este documento reúne todas as configurações já realizadas no painel da Meta e no ambiente local (FastAPI + Cloudflare Tunnel), além do checklist exato do que falta concluir para iniciar os testes de ponta a ponta.

---

## 1. Dados e Parâmetros do Ambiente Atual

* **URL Pública do Túnel (Cloudflare):** `https://waiver-facilities-answering-champagne.trycloudflare.com`
* **Domínio Permitido (sem protocolo):** `waiver-facilities-answering-champagne.trycloudflare.com`
* **Endpoint do Webhook (Callback URL):** `https://waiver-facilities-answering-champagne.trycloudflare.com/api/v1/whatsapp/webhook`
* **Verify Token (Webhook):** `sora-verify-preview` *(certifique-se de que o `.env` do FastAPI usa este mesmo valor)*
* **URLs Legais / Institucionais (para publicação do App):**
  * **Política de Privacidade:** `https://waiver-facilities-answering-champagne.trycloudflare.com/privacy`
  * **Exclusão de Dados:** `https://waiver-facilities-answering-champagne.trycloudflare.com/data-deletion`
  * **Termos de Serviço:** `https://waiver-facilities-answering-champagne.trycloudflare.com/terms`

*(Lembrete: Como a URL do `trycloudflare.com` muda sempre que o processo do `cloudflared` é reiniciado, atualize esses campos no painel da Meta caso reinicie o túnel).*

---

## 2. O Que Já Foi Feito (Concluído)

### 2.1. Conta de Desenvolvedor e Portfólio Empresarial
* Criação da conta no **Meta for Developers** e vinculação ao Portfólio Empresarial.
* Criação do aplicativo com o caso de uso **Conectar-se com clientes pelo WhatsApp**.

### 2.2. Configurações do Login do Facebook para Empresas (OAuth e SDK)
Na aba **Login do Facebook para Empresas > Configurações**:
* **Modo estrito para URIs de redirecionamento:** Ativado (`Sim`).
* **URIs de redirecionamento do OAuth válidos:**
  * `https://waiver-facilities-answering-champagne.trycloudflare.com/`
  * `https://waiver-facilities-answering-champagne.trycloudflare.com`
* **Domínios permitidos para o SDK do JavaScript:**
  * `waiver-facilities-answering-champagne.trycloudflare.com`
* **Entrar com o SDK do JavaScript:** Ativado (`Sim`) para permitir o popup do *Embedded Signup v4* no navegador.

### 2.3. Início da Configuração do Embedded Signup v4
Na aba **Login do Facebook para Empresas > Configurações (Configurations)**:
* Selecionado **Token de acesso do usuário do sistema** (*System User Access Token*), garantindo acesso contínuo à conta do WhatsApp Business (WABA) dos estabelecimentos sem depender de login ativo no navegador.
* Mantidos desmarcados os ativos extras (*Páginas, Contas de anúncios, Catálogos, Pixels, Contas do Instagram*) para não exigir que clínicas/salões tenham Página no Facebook para conectar o WhatsApp.

### 2.4. Rotas Legais e Publicação do App (Modo Ao Vivo)
* Criação/configuração das rotas públicas (`/privacy`, `/data-deletion` e `/terms`) retornando status HTTP `200 OK`.
* Preenchimento das URLs em **Configurações do app > Básico** e mudança do status do app para **Publicado** (necessário para que a Meta envie webhooks reais de mensagens enviadas pelo celular, sem gerar custos financeiros durante os testes).

---

## 3. O Que Ainda Falta Fazer (Próximos Passos)

Siga esta ordem exata para finalizar a integração:

### Passo 1: Finalizar o Assistente do Embedded Signup e obter o `WHATSAPP_CONFIG_ID`
1. No painel da Meta, volte à tela de criação em **Login do Facebook para Empresas > Configurações (Configurations)**.
2. Na etapa de **Escolher permissões**, marque exclusivamente:
   * `whatsapp_business_management`
   * `whatsapp_business_messaging`
3. Dê um nome à configuração (ex.: `Embedded Signup WhatsApp v4`) e clique em **Criar / Concluir**.
4. Na tabela de configurações criadas, copie o **ID numérico da configuração** gerado.
5. Adicione essa chave no arquivo `.env` do seu projeto:
   ```env
   WHATSAPP_CONFIG_ID=seu_id_numerico_aqui
   WHATSAPP_VERIFY_TOKEN=sora-verify-preview
   ```

### Passo 2: Configurar e Validar o Webhook do WhatsApp
1. Com o servidor **FastAPI** e o túnel **`cloudflared`** rodando localmente, acesse no painel da Meta:
   **Casos de uso > WhatsApp > Configuração** (ou *Etapa 2. Configuração da produção*).
2. Clique em **Editar** na seção **Webhook** e preencha:
   * **URL de retorno de chamada (Callback URL):**
     ```text
     https://waiver-facilities-answering-champagne.trycloudflare.com/api/v1/whatsapp/webhook
     ```
   * **Token de verificação (Verify token):**
     ```text
     sora-verify-preview
     ```
3. Clique em **Verificar e salvar** (a Meta enviará uma requisição `GET` para validar o token no seu FastAPI).

### Passo 3: Assinar os Campos do Webhook
1. Logo abaixo da URL salva, clique em **Gerenciar** (ao lado de *Campos do webhook*).
2. Localize e clique em **Inscrever-se** nos seguintes eventos:
   * `messages` (recebimento de mensagens e status de entrega/leitura)
   * `account_update` (atualizações de status da conta WABA conectada via Embedded Signup)
3. Confirme que ambos aparecem como inscritos/ativos.

### Passo 4: Teste Real de Ponta a Ponta (Sem Custo)
1. Acesse **WhatsApp > Configuração da API (API Setup)** no painel da Meta.
2. Em **Para (To)**, adicione e valide o seu número de celular pessoal como destinatário de teste (usando o código enviado via WhatsApp).
3. Do seu celular, envie um **"Oi"** para o **Número de teste** exibido no painel da Meta.
4. Verifique no terminal do seu **FastAPI** a chegada do payload `POST /api/v1/whatsapp/webhook` e o disparo da resposta automática.
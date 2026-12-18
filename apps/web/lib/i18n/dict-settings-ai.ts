export const ptBR: Record<string, string> = {
  // Configurações > Agenda & score
  "settings.agenda.title": "Agenda & score",
  "settings.agenda.subtitle":
    "Regras de sinal para clientes com score baixo. O motivo nunca é revelado ao cliente.",
  "settings.agenda.panelTitle": "Sinal por score",
  "settings.agenda.scoreLabel": "Score mínimo",
  "settings.agenda.scoreHint":
    "Clientes com score abaixo deste limite (0–100) passam a exigir sinal, mesmo que o serviço não tenha sinal próprio. O motivo nunca é mostrado ao cliente.",
  "settings.agenda.scoreHelpLabel": "Ajuda sobre score mínimo",
  "settings.agenda.scorePlaceholder": "Ex.: 70",
  "settings.agenda.depositLabel": "Sinal para score baixo (R$)",
  "settings.agenda.depositHint":
    "Valor do Pix/sinal cobrado quando o cliente está abaixo do score mínimo. Preencha os dois campos ou deixe ambos vazios para desativar.",
  "settings.agenda.depositHelpLabel": "Ajuda sobre sinal por score baixo",
  "settings.agenda.depositPlaceholder": "Ex.: 50.00",
  "settings.agenda.note":
    "Deixe os dois campos vazios para desativar a exigência por score. Serviços com sinal próprio continuam usando a regra do catálogo.",
  "settings.agenda.save": "Salvar agenda e score",

  // Configurações > Financeiro
  "settings.finance.title": "Financeiro",
  "settings.finance.subtitle":
    "Provisão opcional de dízimo e oferta exibida na DRE e no painel financeiro.",
  "settings.finance.ownerOnly":
    "A configuração de dízimo e oferta é exclusiva do dono/gestor.",
  "settings.finance.titheTitle": "Dízimo & oferta",
  "settings.finance.enableTithe": "Ativar controle de dízimo e oferta",
  "settings.finance.tithePercentage": "Dízimo (%)",
  "settings.finance.titheHint":
    "Percentual opcional provisionado sobre a base configurada da DRE. Não gera pagamento automático; apenas acompanha a provisão e as entregas.",
  "settings.finance.titheHelpLabel": "Ajuda sobre percentual de dízimo",
  "settings.finance.offeringLabel": "Oferta fixa (R$)",
  "settings.finance.offeringHint":
    "Valor fixo opcional de oferta somado à provisão. Use 0,00 para não provisionar oferta.",
  "settings.finance.offeringHelpLabel": "Ajuda sobre oferta fixa",
  "settings.finance.note":
    "A DRE só mostra as linhas de dízimo/oferta quando a flag estiver ativa. O card de entregas fica em Financeiro → Dízimo & oferta.",
  "settings.finance.nfseTitle": "NFS-e",
  "settings.finance.nfseHint":
    "Em produção, a emissão real depende de provedor fiscal conectado e credenciais municipais. O provedor mock emite apenas para testes.",
  "settings.finance.nfseHelpLabel": "Ajuda sobre emissão de NFS-e",
  "settings.finance.enableNfse": "Habilitar emissão de NFS-e",
  "settings.finance.provider": "Provedor",
  "settings.finance.providerMock": "Mock (homologação)",
  "settings.finance.municipality": "Município",
  "settings.finance.serviceCode": "Código do serviço",
  "settings.finance.fiscalEmail": "E-mail fiscal",
  "settings.finance.save": "Salvar financeiro",

  // Configurações > Agente SORA IA
  "agent.title": "Agente SORA IA",
  "agent.subtitle":
    "Nome, tom de voz, saudação, políticas e informações usadas nas respostas do atendente virtual, além do provedor de IA.",
  "agent.providerTitle": "Provedor de IA",
  "agent.providerSubtitle":
    "A Groq reescreve a resposta; preços, links e privacidade continuam no motor determinístico da Sora.",
  "agent.providerPillGroq": "groq",
  "agent.providerPillDeterministic": "determinístico",
  "agent.ownerOnlyProvider":
    "Somente o proprietário pode alterar o provedor e a chave de IA.",
  "agent.providerLabel": "Provedor",
  "agent.providerHint":
    "Determinístico responde sem custo de IA. Groq habilita reescrita natural, agente WhatsApp com ferramentas e voz (Whisper) usando a chave da própria clínica.",
  "agent.providerHelpLabel": "Ajuda sobre provedor de IA",
  "agent.providerOptionDeterministic": "Determinístico (sem custo)",
  "agent.providerOptionGroq": "Groq",
  "agent.modelLabel": "Modelo",
  "agent.modelHint":
    "Modelo de conversa usado pela SORA IA. Atualize a lista e escolha um modelo disponível no catálogo atual do provedor.",
  "agent.modelHelpLabel": "Ajuda sobre modelo de IA",
  "agent.refreshModels": "Atualizar modelos",
  "agent.modelsCount": "{chat} de chat · {voice} de voz",
  "agent.modelMissing":
    "O modelo salvo não aparece na lista atual da Groq. Verifique se ele ainda existe antes de testar.",
  "agent.modelTip":
    "Dica: `openai/gpt-oss-20b` responde mais rápido; `openai/gpt-oss-120b` é mais capaz em comandos complexos.",
  "agent.fallbackLabel": "Modelo secundário (limite de uso)",
  "agent.fallbackPlaceholder": "Automático",
  "agent.fallbackHint":
    "Usado só quando o modelo principal atingir o limite do provedor. Deixe vazio para o sistema escolher automaticamente.",
  "agent.transcriptionLabel": "Modelo de transcrição (voz)",
  "agent.transcriptionHint":
    "Modelo Whisper usado para transcrever os áudios dos comandos de voz. É separado do modelo de conversa.",
  "agent.transcriptionMissing":
    "O modelo de transcrição salvo não aparece na lista atual da Groq.",
  "agent.keyLabel": "Chave da Groq",
  "agent.keyHint":
    "A chave fica cifrada no banco, nunca é exibida novamente e só o Dono pode alterá-la. A mensagem do cliente passa por pseudonimização antes de ir ao provedor.",
  "agent.keyHelpLabel": "Ajuda sobre a chave da Groq",
  "agent.keyPlaceholderSaved": "•••••••• (chave salva)",
  "agent.keyNote":
    "A chave fica cifrada no banco e nunca é retornada pela API. A mensagem do cliente é enviada à Groq; use com base legal de tratamento de dados.",
  "agent.testing": "Testando…",
  "agent.testConnection": "Testar conexão",
  "agent.removeSavedKey": "Remover chave salva",
  "agent.saveKeyBeforeTest": "Salve a chave antes de testar a conexão.",
  "agent.testSuccess":
    "Groq OK · {model} · {latency} ms · resposta “{reply}”",
  "agent.noCostNote":
    "Modo sem custo: respostas determinísticas, sem enviar dados a provedores externos.",
  "agent.removeGroqKey": "Remover chave da Groq salva",
  "agent.personaTitle": "Persona e conhecimento",
  "agent.personaSubtitle":
    "Usados tanto no modo determinístico quanto na Groq.",
  "agent.nameLabel": "Nome do agente",
  "agent.toneLabel": "Tom de voz",
  "agent.toneWarm": "Acolhedor",
  "agent.toneFormal": "Formal",
  "agent.toneCasual": "Descontraído",
  "agent.toneDirect": "Direto e objetivo",
  "agent.welcomeLabel": "Saudação personalizada",
  "agent.welcomePlaceholder":
    "Ex.: Oi! Aqui é a Bia do Studio. Como posso ajudar?",
  "agent.knowledgeLabel": "Base de conhecimento e regras",
  "agent.knowledgePlaceholder":
    "Endereço, serviços, convênios, observações do negócio…",
  "agent.cancellationLabel": "Política de cancelamento e atraso",
  "agent.addressLabel": "Endereço e estacionamento",
  "agent.upsellLabel": "Sugestão de upsell",
  "agent.upsellPlaceholder":
    "Ex.: Ao agendar corte, sugerir hidratação.",
  "agent.save": "Salvar agente e IA",
  "agent.modelsLoadError": "Não foi possível carregar os modelos da Groq.",
  "agent.testError": "Falha ao testar a conexão com a Groq.",

  // Configurações > Automações
  "automations.title": "Automações",
  "automations.subtitle":
    "Confirmações, lembretes, pós-atendimento e recuperação de clientes pelo WhatsApp.",
  "automations.refresh": "Atualizar",
  "automations.runNow": "Executar agora",
  "automations.running": "Executando…",
  "automations.optOutNote":
    "Clientes com opt-out de WhatsApp ou com automações pausadas ficam com as execuções ignoradas (SKIPPED), sem envio de mensagens.",
  "automations.rulesTitle": "Réguas de relacionamento",
  "automations.loadingRules": "Carregando réguas…",
  "automations.active": "Ativa",
  "automations.inactive": "Inativa",
  "automations.variablesLabel": "Variáveis:",
  "automations.saveRule": "Salvar régua",
  "automations.recentRuns": "Execuções recentes",
  "automations.noRuns": "Nenhuma execução registrada.",
  "automations.colRule": "Régua",
  "automations.colScheduled": "Agendada",
  "automations.colStatus": "Status",
  "automations.colSent": "Enviada",
  "automations.colError": "Erro",
  "automations.ruleFallback": "Régua",
  "automations.birthdayTitle": "Crédito de aniversário",
  "automations.birthdayLabel": "Valor do crédito (R$)",
  "automations.birthdayHint":
    "Crédito gerado 1x por ano para aniversariantes dos próximos 7 dias, válido por 30 dias. Clientes sem opt-in, pausados ou bloqueados não recebem a mensagem.",
  "automations.birthdayHelpLabel": "Ajuda sobre crédito de aniversário",
  "automations.birthdayNote":
    "Zero desativa a geração. A geração roda 1x por ano por cliente e o crédito vale 30 dias.",
  "automations.saveCredit": "Salvar crédito",
  "automations.trigger.BOOKING_CONFIRMATION": "Confirmação imediata",
  "automations.trigger.REMINDER_24H": "Lembrete 24h",
  "automations.trigger.REMINDER_2H": "Lembrete 2h",
  "automations.trigger.CHECKIN_REMINDER": "Lembrete de check-in",
  "automations.trigger.POST_SERVICE": "Pós-atendimento",
  "automations.trigger.WINBACK_60D": "Recuperação 60 dias",
  "automations.trigger.BIRTHDAY": "Aniversário",
  "automations.status.PENDING": "Pendente",
  "automations.status.SENT": "Enviado",
  "automations.status.SKIPPED": "Ignorado",
  "automations.status.FAILED": "Falhou",
  "automations.loadError": "Falha ao carregar automações.",
  "automations.ruleSaved": 'Automação "{name}" salva.',
  "automations.saveRuleError": "Falha ao salvar automação.",
  "automations.runSummary":
    "{processed} processada(s): {sent} enviada(s), {failed} falha(s), {skipped} ignorada(s).",
  "automations.runError": "Falha ao executar automações.",

  // Configurações > WhatsApp
  "whatsapp.title": "WhatsApp",
  "whatsapp.subtitle":
    "Conecte o número da própria clínica pelo Embedded Signup da Meta. A cobrança das mensagens fica na conta Meta da clínica, não na Sora.",
  "whatsapp.connected": "conectado",
  "whatsapp.disconnected": "desconectado",
  "whatsapp.loading": "Carregando conexão…",
  "whatsapp.serverNotConfiguredTitle":
    "Integração ainda não configurada no servidor",
  "whatsapp.serverNotConfiguredText":
    "O administrador da Sora precisa definir o App ID, o Config ID do Embedded Signup e o App Secret da Meta. Enquanto isso, use o simulador da SORA IA para validar o fluxo gratuitamente.",
  "whatsapp.connectionTitle": "Conexão da clínica",
  "whatsapp.tokenNote": "Token armazenado criptografado e nunca exibido.",
  "whatsapp.pinLabel": "PIN de verificação em duas etapas (6 dígitos)",
  "whatsapp.pinHint":
    "PIN exigido pela Meta ao registrar o número na Cloud API. Guarde-o; ele não é exibido novamente e será pedido em verificações futuras.",
  "whatsapp.pinHelpLabel": "Ajuda sobre PIN do WhatsApp",
  "whatsapp.pinHelp":
    "Você define este PIN agora. Ele será usado no registro do número na Cloud API; guarde-o para a verificação em duas etapas.",
  "whatsapp.quality": "Qualidade",
  "whatsapp.phoneNumberId": "ID do número de telefone",
  "whatsapp.registration": "Registro Cloud API",
  "whatsapp.connectedAt": "Conectado em",
  "whatsapp.registrationFailedTitle": "Registro na Cloud API não confirmado",
  "whatsapp.registrationFailedFallback":
    "A Meta recusou o registro do número.",
  "whatsapp.registrationFailedNote":
    "Se o número já estava registrado, o envio pode funcionar mesmo assim. Caso contrário, reconecte com outro PIN.",
  "whatsapp.reconnecting": "Conectando…",
  "whatsapp.reconnect": "Reconectar número",
  "whatsapp.disconnect": "Desconectar",
  "whatsapp.ownerOnlyReconnect":
    "Somente o proprietário pode reconectar ou desconectar.",
  "whatsapp.noneConnected":
    "Nenhum número conectado. Ao conectar, a SORA IA passa a responder no WhatsApp real da clínica e os lembretes usam o número da própria clínica.",
  "whatsapp.openingMeta": "Abrindo a Meta…",
  "whatsapp.connect": "Conectar WhatsApp",
  "whatsapp.askOwner":
    "Peça ao proprietário da clínica para conectar o número.",
  "whatsapp.howItWorksTitle": "Como funciona",
  "whatsapp.howItWorksSubtitle":
    "Modelo Tech Provider: cada clínica usa a própria conta Meta.",
  "whatsapp.step1Before": "O proprietário clica em",
  "whatsapp.step1After": "e faz login na Meta.",
  "whatsapp.step2":
    "A Meta pede a criação ou seleção do WhatsApp Business e do número da clínica, além do cartão dela para as tarifas.",
  "whatsapp.step3":
    "A Sora inscreve o app no WABA, cifra o token e ativa a SORA IA nesse número.",
  "whatsapp.isolationNoteBefore":
    "O número fica isolado por clínica: bloqueios, qualidade e custos de uma não afetam as outras. Para testar sem Meta, use o",
  "whatsapp.simulatorLink": "simulador da SORA IA",
  "whatsapp.registration.REGISTERED": "registrado",
  "whatsapp.registration.FAILED": "não confirmado",
  "whatsapp.registration.PENDING": "pendente",
  "whatsapp.registration.SKIPPED": "não se aplica",
  "whatsapp.loadError": "Falha ao carregar a conexão WhatsApp.",
  "whatsapp.cancelledStep": "Conexão cancelada na etapa {step}.",
  "whatsapp.cancelled": "Conexão com a Meta cancelada.",
  "whatsapp.metaRefused": "A Meta recusou: {message}",
  "whatsapp.metaSignupError":
    "A Meta reportou um erro no Embedded Signup.",
  "whatsapp.metaMissingNumber":
    "A Meta não retornou o número. Refira o Embedded Signup no painel da Meta.",
  "whatsapp.metaOnlyWaba":
    "A Meta concluiu o fluxo sem um número de telefone. No popup, selecione ou cadastre um número do WhatsApp Business e tente novamente.",
  "whatsapp.metaMissingSession":
    "A Meta concluiu o login, mas não retornou os dados do número (WABA/número). Verifique o domínio autorizado na Meta e tente novamente.",
  "whatsapp.metaMissingCode":
    "A Meta retornou os dados do número, mas não concluiu o login. Tente novamente.",
  "whatsapp.connectedRegistered":
    "WhatsApp conectado e número registrado na Cloud API.",
  "whatsapp.connectedUnregistered":
    "WhatsApp conectado. O registro na Cloud API não foi confirmado; veja o aviso abaixo.",
  "whatsapp.connectError": "Falha ao conectar o WhatsApp.",
  "whatsapp.pinRequired": "Defina um PIN de 6 dígitos antes de conectar.",
  "whatsapp.loginNotCompleted": "Login na Meta não concluído.",
  "whatsapp.loginError": "Falha ao abrir o login da Meta.",
  "whatsapp.disconnectConfirm":
    "Desconectar o WhatsApp? O número deixa de receber mensagens da SORA IA.",
  "whatsapp.disconnectedNotice": "WhatsApp desconectado.",
  "whatsapp.disconnectError": "Falha ao desconectar o WhatsApp.",
  "whatsapp.connectionType": "Tipo de conexão",
  "whatsapp.testMode": "Homologação (número de teste Meta)",
  "whatsapp.embeddedSignupMode": "Embedded Signup",
  "whatsapp.testTitle": "Homologação — número de teste Meta",
  "whatsapp.testSubtitle":
    "Conexão de desenvolvimento usando o número de teste da Meta, sem Embedded Signup. Use apenas para homologação; não é a conexão de produção.",
  "whatsapp.testHint":
    "No painel da Meta, abra Casos de uso > Conectar no WhatsApp > Etapa 1. Experimente, copie o Phone Number ID, o ID da conta de mensagens (WABA) e gere um token de acesso. Adicione e verifique seu celular como destinatário de teste. O token é cifrado no servidor e nunca é exibido novamente; esta conexão substitui a atual da clínica.",
  "whatsapp.testPhoneNumberId": "Phone Number ID do número de teste",
  "whatsapp.testWabaId": "ID da conta de mensagens (WABA)",
  "whatsapp.testAccessToken": "Token de acesso da Meta",
  "whatsapp.testConnect": "Conectar número de teste",
  "whatsapp.testConnecting": "Conectando número de teste…",
  "whatsapp.testConnected":
    "Número de teste conectado em modo de homologação.",
  "whatsapp.testConnectError": "Falha ao conectar o número de teste.",
  "whatsapp.testFieldsRequired":
    "Informe Phone Number ID, WABA ID e token de acesso válidos.",
  "whatsapp.sdkUnavailable": "SDK do Facebook indisponível.",
  "whatsapp.sdkLoadError": "Não foi possível carregar o SDK da Meta.",

  // Configurações > Dados & LGPD
  "privacy.title": "Dados & LGPD",
  "privacy.subtitle":
    "Perfil do negócio e portabilidade dos dados da clínica.",
  "privacy.businessProfileTitle": "Perfil do negócio",
  "privacy.businessProfileNote":
    "O perfil é definido pelo administrador do sistema no console master e controla os módulos clínicos exibidos.",
  "privacy.profile.MEDICAL_CLINIC": "Clínica médica",
  "privacy.profile.AESTHETICS": "Clínica de estética",
  "privacy.profile.PODOLOGY": "Podologia",
  "privacy.profile.SALON": "Salão de beleza",
  "privacy.profile.BARBERSHOP": "Barbearia",
  "privacy.profile.GENERAL": "Multisserviços",
  "privacy.portabilityTitle": "Portabilidade LGPD",
  "privacy.portabilitySubtitle":
    "Baixe um JSON com clientes, agenda, financeiro, prontuários, consentimentos, créditos e catálogo.",
  "privacy.generating": "Gerando…",
  "privacy.exportButton": "Exportar dados (LGPD)",
  "privacy.ownerOnly": "Exportação exclusiva do dono/gestor.",
  "privacy.exported": "Exportação LGPD gerada.",
  "privacy.exportError": "Falha ao exportar dados.",

  // SORA IA & Conversas
  "ai.brand": "SORA IA",
  "ai.title": "SORA IA & Conversas",
  "ai.subtitle":
    "Resumo do atendente virtual, histórico do WhatsApp e escalonamento para humano.",
  "ai.configureAgent": "Configurar agente",
  "ai.status.OPEN": "SORA IA",
  "ai.status.HUMAN": "Atendimento humano",
  "ai.status.CLOSED": "Encerrada",
  "ai.intent.booking": "Agendamento",
  "ai.intent.my_appointments": "Meus agendamentos",
  "ai.intent.prices": "Preços",
  "ai.intent.human": "Escalado para humano",
  "ai.intent.takeover": "Atendimento humano",
  "ai.intent.greeting": "Saudação",
  "ai.intent.guardrail": "Guardrail",
  "ai.intent.fallback": "Dúvida",
  "ai.intent.approval": "Aprovação",
  "ai.intent.policy": "Política",
  "ai.intent.location": "Endereço",
  "ai.filter.ALL": "Todas",
  "ai.filter.APPROVAL": "Aprovações",
  "ai.filter.OPEN": "SORA IA",
  "ai.filter.HUMAN": "Humano",
  "ai.filter.CLOSED": "Encerradas",
  "ai.statAgentLabel": "Agente",
  "ai.statAgentNote": "Atendimento automático 24/7",
  "ai.statOpenLabel": "Conversas abertas",
  "ai.statOpenNote": "Conduzidas pela SORA IA",
  "ai.statHumanLabel": "Precisam de humano",
  "ai.statHumanNote": "Aguardando a equipe",
  "ai.statApprovalsLabel": "Aprovações",
  "ai.statApprovalsNote": "Exceções aguardando decisão",
  "ai.statMessagesLabel": "Mensagens hoje",
  "ai.statMessagesNote": "{count} agendamento(s) hoje",
  "ai.commandTitle": "Central de Comando",
  "ai.commandSubtitle":
    "Fale ou escreva. A SORA IA consulta a agenda, prepara ações e pede sua confirmação antes de executar.",
  "ai.commandLabel": "Comando",
  "ai.commandPlaceholder":
    "Ex.: qual a agenda de amanhã? / encaixe a Maria com o João amanhã às 15h / gere o resumo financeiro do mês",
  "ai.stopRecording": "Parar gravação",
  "ai.transcribing": "Transcrevendo…",
  "ai.recordAudio": "Gravar áudio",
  "ai.cancel": "Cancelar",
  "ai.consulting": "Consultando…",
  "ai.sendCommand": "Enviar comando",
  "ai.newConversation": "Nova conversa",
  "ai.pendingActions": "Ações aguardando confirmação",
  "ai.confirm": "Confirmar",
  "ai.simulatorTitle": "Simulador WhatsApp",
  "ai.simulatorSubtitle":
    "Teste o fluxo agora, sem cadastro na Meta e sem enviar mensagem real.",
  "ai.simulatorMock": "mock",
  "ai.phoneLabel": "Telefone",
  "ai.messageLabel": "Mensagem",
  "ai.simMessagePlaceholder": "Oi, quero agendar um horário",
  "ai.simulating": "Simulando…",
  "ai.sendSimulation": "Enviar simulação",
  "ai.simulatorHint":
    "Use um telefone existente para testar “meus agendamentos” ou um novo para testar saudação, preços e link mágico.",
  "ai.conversationsTitle": "Conversas",
  "ai.loading": "Carregando…",
  "ai.noConversations": "Nenhuma conversa neste filtro.",
  "ai.approvalPending": "Aprovação pendente",
  "ai.noMessages": "Sem mensagens",
  "ai.birthdaysTitle": "Aniversários (7 dias)",
  "ai.birthdayToday": "hoje",
  "ai.birthdayInDays": "em {days}d",
  "ai.noBirthdays": "Nenhum aniversariante próximo.",
  "ai.creditsTitle": "Créditos gerados",
  "ai.generating": "Gerando…",
  "ai.generateCredits": "Gerar créditos",
  "ai.creditValidUntil": "válido até {date} · usado {amount}",
  "ai.noCredits":
    "Nenhum crédito gerado neste ano. Configure o valor em Configurações.",
  "ai.selectConversation":
    "Selecione uma conversa para ver o histórico.",
  "ai.approveException": "Aprovar exceção",
  "ai.takeover": "Assumir conversa",
  "ai.close": "Encerrar",
  "ai.needsApproval": "Precisa de aprovação",
  "ai.approvalFallback": "Exceção solicitada pelo cliente.",
  "ai.replyAria": "Resposta",
  "ai.replyPlaceholder": "Escreva uma resposta como recepção…",
  "ai.sending": "Enviando…",
  "ai.send": "Enviar",
  "ai.closedNote":
    "Conversa encerrada. O histórico permanece disponível.",
  "ai.mockNote":
    "Canal mock: o envio real pelo WhatsApp e o LLM (PydanticAI) entram na integração final. As respostas atuais são determinísticas e passam pelos guardrails Zero-Leak.",
  "ai.loadError": "Falha ao carregar a central.",
  "ai.openConversationError": "Falha ao abrir conversa.",
  "ai.takeoverNotice": "Atendimento assumido pela equipe.",
  "ai.takeoverError": "Falha ao assumir conversa.",
  "ai.approveNotice":
    "Exceção aprovada e conversa devolvida à SORA IA.",
  "ai.approveError": "Falha ao aprovar exceção.",
  "ai.simulateNotice": "Mensagem simulada e conversa atualizada.",
  "ai.simulateError": "Falha ao simular mensagem.",
  "ai.commandError": "Não foi possível executar o comando.",
  "ai.confirmError": "Não foi possível confirmar a ação.",
  "ai.audioUnsupported":
    "Seu navegador não suporta gravação de áudio.",
  "ai.recordError": "Falha na gravação do áudio. Tente novamente.",
  "ai.audioEmpty": "O áudio gravado ficou vazio. Tente novamente.",
  "ai.transcribeError": "Não foi possível transcrever o áudio.",
  "ai.micError": "Não foi possível acessar o microfone.",
  "ai.sendError": "Falha ao enviar mensagem.",
  "ai.closeNotice": "Conversa encerrada.",
  "ai.closeError": "Falha ao encerrar conversa.",
  "ai.creditsCreated": "{count} crédito(s) gerado(s) · R$ {amount}",
  "ai.noNewBirthdays": "Nenhum aniversariante novo para creditar.",
  "ai.creditsError": "Falha ao gerar créditos de aniversário.",
  "ai.restricted": "Apenas dono ou administrador acessa a SORA IA.",

  // Link público (chaves remanescentes)
  "public.status.SCHEDULED": "Agendado",
  "public.status.PENDING_DEPOSIT": "Aguardando sinal",
  "public.status.CONFIRMED": "Confirmado",
  "public.status.CANCELLED": "Cancelado",
  "public.status.EXPIRED": "Expirado",
  "public.status.COMPLETED": "Concluído",
  "public.status.NO_SHOW": "Faltou",
  "public.contextLoadError":
    "Não foi possível abrir a agenda da clínica.",
  "public.slotsLoadError":
    "Não foi possível carregar os horários. Tente novamente.",
  "public.fillRequired":
    "Escolha o serviço, o profissional, o horário e informe seu nome.",
  "public.bookingError":
    "Não foi possível concluir o agendamento. Tente novamente.",
  "public.confirmSuccess": "Agendamento confirmado.",
  "public.confirmError": "Não foi possível confirmar o agendamento.",
  "public.cancelConfirm": "Cancelar o agendamento de {service}?",
  "public.cancelSuccess": "Agendamento cancelado.",
  "public.cancelError": "Não foi possível cancelar o agendamento.",
  "public.chooseNewSlot": "Escolha um novo horário.",
  "public.rescheduleSuccess": "Agendamento reagendado.",
  "public.rescheduleError": "Não foi possível reagendar o agendamento.",
  "public.nameBeforePlan": "Informe seu nome antes de assinar o plano.",
  "public.planActivated": "Plano {plan} ativado!",
  "public.planActivatedGeneric": "Plano ativado!",
  "public.planError":
    "Não foi possível contratar o plano. Tente novamente.",
  "public.paymentExpired":
    "O pagamento expirou. Escolha um novo horário.",
  "public.pixConfirmError":
    "Não foi possível confirmar o Pix. Tente novamente.",
  "public.quotaUsed":
    "Cota do seu plano utilizada neste agendamento.",
  "public.depositNote":
    "Pague o sinal para confirmar seu horário. Sem o pagamento, ele é liberado após 10 minutos.",
  "public.greeting": "Olá, {name}!",
  "public.heroTitle": "Agende seu horário",
  "public.bookingSubtitle":
    "Escolha o serviço, o profissional e um horário livre. Leva menos de um minuto.",
  "public.noSelfAppointments":
    "Você ainda não possui agendamentos por aqui.",
  "public.planQuotaUsed": "Cota do plano utilizada",
  "public.checkedInAt": "Check-in realizado às {time}",
  "public.pendingDeposit": "Sinal pendente: {amount}",
  "public.checkIn": "Fazer check-in",
  "public.newDate": "Nova data",
  "public.newDateAria": "Nova data do agendamento",
  "public.noRescheduleSlots": "Nenhum horário livre neste dia.",
  "public.pixQrAlt": "QR Code Pix",
  "public.planUsesPerCycle": "{count}x por ciclo",
  "public.billingMonthly": "por mês",
  "public.billingQuarterly": "por trimestre",
};

export const enUS: Record<string, string> = {
  "settings.agenda.title": "Schedule & score",
  "settings.agenda.subtitle":
    "Deposit rules for low-score clients. The reason is never shown to the client.",
  "settings.agenda.panelTitle": "Score-based deposit",
  "settings.agenda.scoreLabel": "Minimum score",
  "settings.agenda.scoreHint":
    "Clients with a score below this limit (0–100) require a deposit, even if the service has no deposit of its own. The reason is never shown to the client.",
  "settings.agenda.scoreHelpLabel": "Help about minimum score",
  "settings.agenda.scorePlaceholder": "e.g. 70",
  "settings.agenda.depositLabel": "Deposit for low score (R$)",
  "settings.agenda.depositHint":
    "Pix/deposit amount charged when the client is below the minimum score. Fill both fields or leave both blank to disable.",
  "settings.agenda.depositHelpLabel": "Help about low-score deposit",
  "settings.agenda.depositPlaceholder": "e.g. 50.00",
  "settings.agenda.note":
    "Leave both fields blank to disable the score requirement. Services with their own deposit keep using the catalog rule.",
  "settings.agenda.save": "Save schedule and score",

  "settings.finance.title": "Finance",
  "settings.finance.subtitle":
    "Optional tithe and offering provision shown in the income statement and finance panel.",
  "settings.finance.ownerOnly":
    "Tithe and offering settings are restricted to the owner/manager.",
  "settings.finance.titheTitle": "Tithe & offering",
  "settings.finance.enableTithe": "Enable tithe and offering tracking",
  "settings.finance.tithePercentage": "Tithe (%)",
  "settings.finance.titheHint":
    "Optional percentage provisioned over the configured income statement base. It does not create automatic payments; it only tracks the provision and deliveries.",
  "settings.finance.titheHelpLabel": "Help about tithe percentage",
  "settings.finance.offeringLabel": "Fixed offering (R$)",
  "settings.finance.offeringHint":
    "Optional fixed offering amount added to the provision. Use 0.00 to not provision an offering.",
  "settings.finance.offeringHelpLabel": "Help about fixed offering",
  "settings.finance.note":
    "The income statement only shows tithe/offering lines when the flag is active. The deliveries card is under Finance → Tithe & offering.",
  "settings.finance.nfseTitle": "NFS-e",
  "settings.finance.nfseHint":
    "In production, actual issuance depends on a connected tax provider and municipal credentials. The mock provider issues for testing only.",
  "settings.finance.nfseHelpLabel": "Help about NFS-e issuance",
  "settings.finance.enableNfse": "Enable NFS-e issuance",
  "settings.finance.provider": "Provider",
  "settings.finance.providerMock": "Mock (staging)",
  "settings.finance.municipality": "Municipality",
  "settings.finance.serviceCode": "Service code",
  "settings.finance.fiscalEmail": "Tax email",
  "settings.finance.save": "Save finance",

  "agent.title": "SORA AI agent",
  "agent.subtitle":
    "Name, tone of voice, greeting, policies and information used in the virtual attendant replies, plus the AI provider.",
  "agent.providerTitle": "AI provider",
  "agent.providerSubtitle":
    "Groq rewrites the reply; prices, links and privacy remain in Sora's deterministic engine.",
  "agent.providerPillGroq": "groq",
  "agent.providerPillDeterministic": "deterministic",
  "agent.ownerOnlyProvider":
    "Only the owner can change the provider and the AI key.",
  "agent.providerLabel": "Provider",
  "agent.providerHint":
    "Deterministic replies at no AI cost. Groq enables natural rewriting, a WhatsApp agent with tools and voice (Whisper) using the clinic's own key.",
  "agent.providerHelpLabel": "Help about AI provider",
  "agent.providerOptionDeterministic": "Deterministic (no cost)",
  "agent.providerOptionGroq": "Groq",
  "agent.modelLabel": "Model",
  "agent.modelHint":
    "Conversation model used by SORA AI. Refresh the list and choose a model available in the provider's current catalog.",
  "agent.modelHelpLabel": "Help about AI model",
  "agent.refreshModels": "Refresh models",
  "agent.modelsCount": "{chat} chat · {voice} voice",
  "agent.modelMissing":
    "The saved model is not in the current Groq list. Check that it still exists before testing.",
  "agent.modelTip":
    "Tip: `openai/gpt-oss-20b` responds faster; `openai/gpt-oss-120b` is more capable with complex commands.",
  "agent.fallbackLabel": "Secondary model (usage limit)",
  "agent.fallbackPlaceholder": "Automatic",
  "agent.fallbackHint":
    "Used only when the main model reaches the provider limit. Leave blank for the system to choose automatically.",
  "agent.transcriptionLabel": "Transcription model (voice)",
  "agent.transcriptionHint":
    "Whisper model used to transcribe voice command audio. It is separate from the conversation model.",
  "agent.transcriptionMissing":
    "The saved transcription model is not in the current Groq list.",
  "agent.keyLabel": "Groq key",
  "agent.keyHint":
    "The key is encrypted in the database, never shown again and only the Owner can change it. The client message goes through pseudonymization before reaching the provider.",
  "agent.keyHelpLabel": "Help about the Groq key",
  "agent.keyPlaceholderSaved": "•••••••• (saved key)",
  "agent.keyNote":
    "The key is encrypted in the database and never returned by the API. The client message is sent to Groq; use it with a legal basis for data processing.",
  "agent.testing": "Testing…",
  "agent.testConnection": "Test connection",
  "agent.removeSavedKey": "Remove saved key",
  "agent.saveKeyBeforeTest": "Save the key before testing the connection.",
  "agent.testSuccess":
    "Groq OK · {model} · {latency} ms · reply “{reply}”",
  "agent.noCostNote":
    "No-cost mode: deterministic replies, without sending data to external providers.",
  "agent.removeGroqKey": "Remove saved Groq key",
  "agent.personaTitle": "Persona and knowledge",
  "agent.personaSubtitle":
    "Used in both deterministic mode and Groq.",
  "agent.nameLabel": "Agent name",
  "agent.toneLabel": "Tone of voice",
  "agent.toneWarm": "Warm",
  "agent.toneFormal": "Formal",
  "agent.toneCasual": "Casual",
  "agent.toneDirect": "Direct and objective",
  "agent.welcomeLabel": "Custom greeting",
  "agent.welcomePlaceholder":
    "e.g. Hi! This is Bia from the Studio. How can I help?",
  "agent.knowledgeLabel": "Knowledge base and rules",
  "agent.knowledgePlaceholder":
    "Address, services, insurance, business notes…",
  "agent.cancellationLabel": "Cancellation and late policy",
  "agent.addressLabel": "Address and parking",
  "agent.upsellLabel": "Upsell suggestion",
  "agent.upsellPlaceholder":
    "e.g. When booking a haircut, suggest a hair treatment.",
  "agent.save": "Save agent and AI",
  "agent.modelsLoadError": "Could not load Groq models.",
  "agent.testError": "Failed to test the Groq connection.",

  "automations.title": "Automations",
  "automations.subtitle":
    "Confirmations, reminders, post-service follow-ups and client win-back via WhatsApp.",
  "automations.refresh": "Refresh",
  "automations.runNow": "Run now",
  "automations.running": "Running…",
  "automations.optOutNote":
    "Clients with WhatsApp opt-out or paused automations have their runs skipped (SKIPPED), without sending messages.",
  "automations.rulesTitle": "Relationship journeys",
  "automations.loadingRules": "Loading journeys…",
  "automations.active": "Active",
  "automations.inactive": "Inactive",
  "automations.variablesLabel": "Variables:",
  "automations.saveRule": "Save journey",
  "automations.recentRuns": "Recent runs",
  "automations.noRuns": "No runs recorded.",
  "automations.colRule": "Journey",
  "automations.colScheduled": "Scheduled",
  "automations.colStatus": "Status",
  "automations.colSent": "Sent",
  "automations.colError": "Error",
  "automations.ruleFallback": "Journey",
  "automations.birthdayTitle": "Birthday credit",
  "automations.birthdayLabel": "Credit amount (R$)",
  "automations.birthdayHint":
    "Credit generated once a year for birthdays in the next 7 days, valid for 30 days. Clients without opt-in, paused or blocked do not receive the message.",
  "automations.birthdayHelpLabel": "Help about birthday credit",
  "automations.birthdayNote":
    "Zero disables generation. Generation runs once a year per client and the credit is valid for 30 days.",
  "automations.saveCredit": "Save credit",
  "automations.trigger.BOOKING_CONFIRMATION": "Immediate confirmation",
  "automations.trigger.REMINDER_24H": "24h reminder",
  "automations.trigger.REMINDER_2H": "2h reminder",
  "automations.trigger.CHECKIN_REMINDER": "Check-in reminder",
  "automations.trigger.POST_SERVICE": "Post-service",
  "automations.trigger.WINBACK_60D": "60-day win-back",
  "automations.trigger.BIRTHDAY": "Birthday",
  "automations.status.PENDING": "Pending",
  "automations.status.SENT": "Sent",
  "automations.status.SKIPPED": "Skipped",
  "automations.status.FAILED": "Failed",
  "automations.loadError": "Failed to load automations.",
  "automations.ruleSaved": 'Automation "{name}" saved.',
  "automations.saveRuleError": "Failed to save automation.",
  "automations.runSummary":
    "{processed} processed: {sent} sent, {failed} failed, {skipped} skipped.",
  "automations.runError": "Failed to run automations.",

  "whatsapp.title": "WhatsApp",
  "whatsapp.subtitle":
    "Connect the clinic's own number through Meta Embedded Signup. Message charges stay on the clinic's Meta account, not on Sora.",
  "whatsapp.connected": "connected",
  "whatsapp.disconnected": "disconnected",
  "whatsapp.loading": "Loading connection…",
  "whatsapp.serverNotConfiguredTitle":
    "Integration not yet configured on the server",
  "whatsapp.serverNotConfiguredText":
    "The Sora administrator must set the Meta App ID, Embedded Signup Config ID and App Secret. Meanwhile, use the SORA AI simulator to validate the flow for free.",
  "whatsapp.connectionTitle": "Clinic connection",
  "whatsapp.tokenNote": "Token stored encrypted and never displayed.",
  "whatsapp.pinLabel": "Two-step verification PIN (6 digits)",
  "whatsapp.pinHint":
    "PIN required by Meta when registering the number on Cloud API. Keep it; it is not shown again and will be requested in future verifications.",
  "whatsapp.pinHelpLabel": "Help about WhatsApp PIN",
  "whatsapp.pinHelp":
    "You set this PIN now. It will be used when registering the number on Cloud API; keep it for two-step verification.",
  "whatsapp.quality": "Quality",
  "whatsapp.phoneNumberId": "Phone number ID",
  "whatsapp.registration": "Cloud API registration",
  "whatsapp.connectedAt": "Connected at",
  "whatsapp.registrationFailedTitle":
    "Cloud API registration not confirmed",
  "whatsapp.registrationFailedFallback":
    "Meta refused to register the number.",
  "whatsapp.registrationFailedNote":
    "If the number was already registered, sending may still work. Otherwise, reconnect with another PIN.",
  "whatsapp.reconnecting": "Connecting…",
  "whatsapp.reconnect": "Reconnect number",
  "whatsapp.disconnect": "Disconnect",
  "whatsapp.ownerOnlyReconnect":
    "Only the owner can reconnect or disconnect.",
  "whatsapp.noneConnected":
    "No number connected. Once connected, SORA AI starts replying on the clinic's real WhatsApp and reminders use the clinic's own number.",
  "whatsapp.openingMeta": "Opening Meta…",
  "whatsapp.connect": "Connect WhatsApp",
  "whatsapp.askOwner":
    "Ask the clinic owner to connect the number.",
  "whatsapp.howItWorksTitle": "How it works",
  "whatsapp.howItWorksSubtitle":
    "Tech Provider model: each clinic uses its own Meta account.",
  "whatsapp.step1Before": "The owner clicks",
  "whatsapp.step1After": "and signs in to Meta.",
  "whatsapp.step2":
    "Meta asks to create or select the WhatsApp Business and the clinic number, plus its card for fees.",
  "whatsapp.step3":
    "Sora registers the app on the WABA, encrypts the token and enables SORA AI on that number.",
  "whatsapp.isolationNoteBefore":
    "The number is isolated per clinic: blocks, quality and costs of one do not affect the others. To test without Meta, use the",
  "whatsapp.simulatorLink": "SORA AI simulator",
  "whatsapp.registration.REGISTERED": "registered",
  "whatsapp.registration.FAILED": "not confirmed",
  "whatsapp.registration.PENDING": "pending",
  "whatsapp.registration.SKIPPED": "not applicable",
  "whatsapp.loadError": "Failed to load the WhatsApp connection.",
  "whatsapp.cancelledStep": "Connection cancelled at step {step}.",
  "whatsapp.cancelled": "Meta connection cancelled.",
  "whatsapp.metaRefused": "Meta refused: {message}",
  "whatsapp.metaSignupError":
    "Meta reported an error in Embedded Signup.",
  "whatsapp.metaMissingNumber":
    "Meta did not return the number. Check Embedded Signup in the Meta panel.",
  "whatsapp.metaOnlyWaba":
    "Meta finished the flow without a phone number. In the popup, select or add a WhatsApp Business number and try again.",
  "whatsapp.metaMissingSession":
    "Meta finished the login but did not return the number data (WABA/number). Check the authorized domain in Meta and try again.",
  "whatsapp.metaMissingCode":
    "Meta returned the number data but did not finish the login. Please try again.",
  "whatsapp.connectedRegistered":
    "WhatsApp connected and number registered on Cloud API.",
  "whatsapp.connectedUnregistered":
    "WhatsApp connected. Cloud API registration was not confirmed; see the notice below.",
  "whatsapp.connectError": "Failed to connect WhatsApp.",
  "whatsapp.pinRequired": "Set a 6-digit PIN before connecting.",
  "whatsapp.loginNotCompleted": "Meta login not completed.",
  "whatsapp.loginError": "Failed to open Meta login.",
  "whatsapp.disconnectConfirm":
    "Disconnect WhatsApp? The number will stop receiving SORA AI messages.",
  "whatsapp.disconnectedNotice": "WhatsApp disconnected.",
  "whatsapp.disconnectError": "Failed to disconnect WhatsApp.",
  "whatsapp.connectionType": "Connection type",
  "whatsapp.testMode": "Staging (Meta test number)",
  "whatsapp.embeddedSignupMode": "Embedded Signup",
  "whatsapp.testTitle": "Staging — Meta test number",
  "whatsapp.testSubtitle":
    "Development connection using the Meta test number without Embedded Signup. For staging/testing only; this is not the production connection.",
  "whatsapp.testHint":
    "In the Meta dashboard, open Use cases > Connect with customers on WhatsApp > Step 1. Try it out, copy the Phone Number ID and the message account ID (WABA), and generate an access token. Add and verify your phone as a test recipient. The token is encrypted on the server and never shown again; this connection replaces the clinic's current one.",
  "whatsapp.testPhoneNumberId": "Test number Phone Number ID",
  "whatsapp.testWabaId": "Message account ID (WABA)",
  "whatsapp.testAccessToken": "Meta access token",
  "whatsapp.testConnect": "Connect test number",
  "whatsapp.testConnecting": "Connecting test number…",
  "whatsapp.testConnected":
    "Test number connected in staging mode.",
  "whatsapp.testConnectError": "Could not connect the test number.",
  "whatsapp.testFieldsRequired":
    "Enter valid Phone Number ID, WABA ID and access token.",
  "whatsapp.sdkUnavailable": "Facebook SDK unavailable.",
  "whatsapp.sdkLoadError": "Could not load the Meta SDK.",

  "privacy.title": "Data & privacy",
  "privacy.subtitle":
    "Business profile and clinic data portability.",
  "privacy.businessProfileTitle": "Business profile",
  "privacy.businessProfileNote":
    "The profile is set by the system administrator in the master console and controls which clinical modules are shown.",
  "privacy.profile.MEDICAL_CLINIC": "Medical clinic",
  "privacy.profile.AESTHETICS": "Aesthetics clinic",
  "privacy.profile.PODOLOGY": "Podology",
  "privacy.profile.SALON": "Beauty salon",
  "privacy.profile.BARBERSHOP": "Barbershop",
  "privacy.profile.GENERAL": "Multi-service",
  "privacy.portabilityTitle": "LGPD portability",
  "privacy.portabilitySubtitle":
    "Download a JSON with clients, schedule, finance, medical records, consents, credits and catalog.",
  "privacy.generating": "Generating…",
  "privacy.exportButton": "Export data (LGPD)",
  "privacy.ownerOnly": "Export restricted to the owner/manager.",
  "privacy.exported": "LGPD export generated.",
  "privacy.exportError": "Failed to export data.",

  "ai.brand": "SORA AI",
  "ai.title": "SORA AI & Conversations",
  "ai.subtitle":
    "Virtual attendant summary, WhatsApp history and human escalation.",
  "ai.configureAgent": "Configure agent",
  "ai.status.OPEN": "SORA AI",
  "ai.status.HUMAN": "Human service",
  "ai.status.CLOSED": "Closed",
  "ai.intent.booking": "Booking",
  "ai.intent.my_appointments": "My appointments",
  "ai.intent.prices": "Prices",
  "ai.intent.human": "Escalated to human",
  "ai.intent.takeover": "Human service",
  "ai.intent.greeting": "Greeting",
  "ai.intent.guardrail": "Guardrail",
  "ai.intent.fallback": "Question",
  "ai.intent.approval": "Approval",
  "ai.intent.policy": "Policy",
  "ai.intent.location": "Address",
  "ai.filter.ALL": "All",
  "ai.filter.APPROVAL": "Approvals",
  "ai.filter.OPEN": "SORA AI",
  "ai.filter.HUMAN": "Human",
  "ai.filter.CLOSED": "Closed",
  "ai.statAgentLabel": "Agent",
  "ai.statAgentNote": "Automated service 24/7",
  "ai.statOpenLabel": "Open conversations",
  "ai.statOpenNote": "Handled by SORA AI",
  "ai.statHumanLabel": "Need a human",
  "ai.statHumanNote": "Waiting for the team",
  "ai.statApprovalsLabel": "Approvals",
  "ai.statApprovalsNote": "Exceptions awaiting decision",
  "ai.statMessagesLabel": "Messages today",
  "ai.statMessagesNote": "{count} appointment(s) today",
  "ai.commandTitle": "Command Center",
  "ai.commandSubtitle":
    "Speak or write. SORA AI checks the schedule, prepares actions and asks for your confirmation before executing.",
  "ai.commandLabel": "Command",
  "ai.commandPlaceholder":
    "e.g. what is tomorrow's schedule? / fit Maria in with João tomorrow at 3pm / generate the month's finance summary",
  "ai.stopRecording": "Stop recording",
  "ai.transcribing": "Transcribing…",
  "ai.recordAudio": "Record audio",
  "ai.cancel": "Cancel",
  "ai.consulting": "Checking…",
  "ai.sendCommand": "Send command",
  "ai.newConversation": "New conversation",
  "ai.pendingActions": "Actions awaiting confirmation",
  "ai.confirm": "Confirm",
  "ai.simulatorTitle": "WhatsApp simulator",
  "ai.simulatorSubtitle":
    "Test the flow now, without Meta signup and without sending a real message.",
  "ai.simulatorMock": "mock",
  "ai.phoneLabel": "Phone",
  "ai.messageLabel": "Message",
  "ai.simMessagePlaceholder": "Hi, I want to book an appointment",
  "ai.simulating": "Simulating…",
  "ai.sendSimulation": "Send simulation",
  "ai.simulatorHint":
    "Use an existing phone to test “my appointments” or a new one to test greeting, prices and magic link.",
  "ai.conversationsTitle": "Conversations",
  "ai.loading": "Loading…",
  "ai.noConversations": "No conversations in this filter.",
  "ai.approvalPending": "Approval pending",
  "ai.noMessages": "No messages",
  "ai.birthdaysTitle": "Birthdays (7 days)",
  "ai.birthdayToday": "today",
  "ai.birthdayInDays": "in {days}d",
  "ai.noBirthdays": "No upcoming birthdays.",
  "ai.creditsTitle": "Generated credits",
  "ai.generating": "Generating…",
  "ai.generateCredits": "Generate credits",
  "ai.creditValidUntil": "valid until {date} · used {amount}",
  "ai.noCredits":
    "No credits generated this year. Set the amount in Settings.",
  "ai.selectConversation":
    "Select a conversation to view the history.",
  "ai.approveException": "Approve exception",
  "ai.takeover": "Take over conversation",
  "ai.close": "Close",
  "ai.needsApproval": "Needs approval",
  "ai.approvalFallback": "Exception requested by the client.",
  "ai.replyAria": "Reply",
  "ai.replyPlaceholder": "Write a reply as the front desk…",
  "ai.sending": "Sending…",
  "ai.send": "Send",
  "ai.closedNote":
    "Conversation closed. The history remains available.",
  "ai.mockNote":
    "Mock channel: real WhatsApp sending and the LLM (PydanticAI) arrive in the final integration. Current replies are deterministic and pass through Zero-Leak guardrails.",
  "ai.loadError": "Failed to load the center.",
  "ai.openConversationError": "Failed to open conversation.",
  "ai.takeoverNotice": "Conversation taken over by the team.",
  "ai.takeoverError": "Failed to take over conversation.",
  "ai.approveNotice":
    "Exception approved and conversation returned to SORA AI.",
  "ai.approveError": "Failed to approve exception.",
  "ai.simulateNotice": "Message simulated and conversation updated.",
  "ai.simulateError": "Failed to simulate message.",
  "ai.commandError": "Could not run the command.",
  "ai.confirmError": "Could not confirm the action.",
  "ai.audioUnsupported": "Your browser does not support audio recording.",
  "ai.recordError": "Audio recording failed. Try again.",
  "ai.audioEmpty": "The recorded audio was empty. Try again.",
  "ai.transcribeError": "Could not transcribe the audio.",
  "ai.micError": "Could not access the microphone.",
  "ai.sendError": "Failed to send message.",
  "ai.closeNotice": "Conversation closed.",
  "ai.closeError": "Failed to close conversation.",
  "ai.creditsCreated": "{count} credit(s) generated · R$ {amount}",
  "ai.noNewBirthdays": "No new birthdays to credit.",
  "ai.creditsError": "Failed to generate birthday credits.",
  "ai.restricted": "Only the owner or administrator can access SORA AI.",

  "public.status.SCHEDULED": "Scheduled",
  "public.status.PENDING_DEPOSIT": "Awaiting deposit",
  "public.status.CONFIRMED": "Confirmed",
  "public.status.CANCELLED": "Cancelled",
  "public.status.EXPIRED": "Expired",
  "public.status.COMPLETED": "Completed",
  "public.status.NO_SHOW": "No-show",
  "public.contextLoadError":
    "Could not open the clinic schedule.",
  "public.slotsLoadError":
    "Could not load available times. Try again.",
  "public.fillRequired":
    "Choose the service, professional, time and enter your name.",
  "public.bookingError":
    "Could not complete the booking. Try again.",
  "public.confirmSuccess": "Appointment confirmed.",
  "public.confirmError": "Could not confirm the appointment.",
  "public.cancelConfirm": "Cancel the appointment for {service}?",
  "public.cancelSuccess": "Appointment cancelled.",
  "public.cancelError": "Could not cancel the appointment.",
  "public.chooseNewSlot": "Choose a new time.",
  "public.rescheduleSuccess": "Appointment rescheduled.",
  "public.rescheduleError": "Could not reschedule the appointment.",
  "public.nameBeforePlan": "Enter your name before subscribing to the plan.",
  "public.planActivated": "Plan {plan} activated!",
  "public.planActivatedGeneric": "Plan activated!",
  "public.planError":
    "Could not subscribe to the plan. Try again.",
  "public.paymentExpired":
    "The payment expired. Choose a new time.",
  "public.pixConfirmError":
    "Could not confirm the Pix payment. Try again.",
  "public.quotaUsed":
    "Your plan quota was used for this appointment.",
  "public.depositNote":
    "Pay the deposit to confirm your time slot. Without payment, it is released after 10 minutes.",
  "public.greeting": "Hi, {name}!",
  "public.heroTitle": "Book your appointment",
  "public.bookingSubtitle":
    "Choose the service, the professional and an available time. It takes less than a minute.",
  "public.noSelfAppointments":
    "You don't have any appointments here yet.",
  "public.planQuotaUsed": "Plan quota used",
  "public.checkedInAt": "Checked in at {time}",
  "public.pendingDeposit": "Pending deposit: {amount}",
  "public.checkIn": "Check in",
  "public.newDate": "New date",
  "public.newDateAria": "New appointment date",
  "public.noRescheduleSlots": "No available times on this day.",
  "public.pixQrAlt": "Pix QR code",
  "public.planUsesPerCycle": "{count}x per cycle",
  "public.billingMonthly": "per month",
  "public.billingQuarterly": "per quarter",
};

export const esES: Record<string, string> = {
  "settings.agenda.title": "Agenda y puntuación",
  "settings.agenda.subtitle":
    "Reglas de señal para clientes con puntuación baja. El motivo nunca se revela al cliente.",
  "settings.agenda.panelTitle": "Señal por puntuación",
  "settings.agenda.scoreLabel": "Puntuación mínima",
  "settings.agenda.scoreHint":
    "Los clientes con puntuación por debajo de este límite (0–100) pasan a exigir señal, aunque el servicio no tenga señal propia. El motivo nunca se muestra al cliente.",
  "settings.agenda.scoreHelpLabel": "Ayuda sobre puntuación mínima",
  "settings.agenda.scorePlaceholder": "Ej.: 70",
  "settings.agenda.depositLabel": "Señal para puntuación baja (R$)",
  "settings.agenda.depositHint":
    "Valor del Pix/señal cobrado cuando el cliente está por debajo de la puntuación mínima. Complete los dos campos o deje ambos vacíos para desactivar.",
  "settings.agenda.depositHelpLabel": "Ayuda sobre señal por puntuación baja",
  "settings.agenda.depositPlaceholder": "Ej.: 50.00",
  "settings.agenda.note":
    "Deje los dos campos vacíos para desactivar la exigencia por puntuación. Los servicios con señal propia siguen usando la regla del catálogo.",
  "settings.agenda.save": "Guardar agenda y puntuación",

  "settings.finance.title": "Finanzas",
  "settings.finance.subtitle":
    "Provisión opcional de diezmo y ofrenda mostrada en el estado de resultados y en el panel financiero.",
  "settings.finance.ownerOnly":
    "La configuración de diezmo y ofrenda es exclusiva del dueño/gestor.",
  "settings.finance.titheTitle": "Diezmo y ofrenda",
  "settings.finance.enableTithe": "Activar control de diezmo y ofrenda",
  "settings.finance.tithePercentage": "Diezmo (%)",
  "settings.finance.titheHint":
    "Porcentaje opcional provisionado sobre la base configurada del estado de resultados. No genera pago automático; solo acompaña la provisión y las entregas.",
  "settings.finance.titheHelpLabel": "Ayuda sobre porcentaje de diezmo",
  "settings.finance.offeringLabel": "Ofrenda fija (R$)",
  "settings.finance.offeringHint":
    "Valor fijo opcional de ofrenda sumado a la provisión. Use 0,00 para no provisionar ofrenda.",
  "settings.finance.offeringHelpLabel": "Ayuda sobre ofrenda fija",
  "settings.finance.note":
    "El estado de resultados solo muestra las líneas de diezmo/ofrenda cuando la flag está activa. La tarjeta de entregas está en Finanzas → Diezmo y ofrenda.",
  "settings.finance.nfseTitle": "NFS-e",
  "settings.finance.nfseHint":
    "En producción, la emisión real depende de un proveedor fiscal conectado y credenciales municipales. El proveedor mock emite solo para pruebas.",
  "settings.finance.nfseHelpLabel": "Ayuda sobre emisión de NFS-e",
  "settings.finance.enableNfse": "Habilitar emisión de NFS-e",
  "settings.finance.provider": "Proveedor",
  "settings.finance.providerMock": "Mock (homologación)",
  "settings.finance.municipality": "Municipio",
  "settings.finance.serviceCode": "Código del servicio",
  "settings.finance.fiscalEmail": "Correo fiscal",
  "settings.finance.save": "Guardar finanzas",

  "agent.title": "Agente SORA IA",
  "agent.subtitle":
    "Nombre, tono de voz, saludo, políticas e información usados en las respuestas del atendiente virtual, además del proveedor de IA.",
  "agent.providerTitle": "Proveedor de IA",
  "agent.providerSubtitle":
    "Groq reescribe la respuesta; precios, enlaces y privacidad siguen en el motor determinista de Sora.",
  "agent.providerPillGroq": "groq",
  "agent.providerPillDeterministic": "determinista",
  "agent.ownerOnlyProvider":
    "Solo el propietario puede cambiar el proveedor y la clave de IA.",
  "agent.providerLabel": "Proveedor",
  "agent.providerHint":
    "Determinista responde sin costo de IA. Groq habilita reescritura natural, agente WhatsApp con herramientas y voz (Whisper) usando la clave de la propia clínica.",
  "agent.providerHelpLabel": "Ayuda sobre proveedor de IA",
  "agent.providerOptionDeterministic": "Determinista (sin costo)",
  "agent.providerOptionGroq": "Groq",
  "agent.modelLabel": "Modelo",
  "agent.modelHint":
    "Modelo de conversación usado por SORA IA. Actualice la lista y elija un modelo disponible en el catálogo actual del proveedor.",
  "agent.modelHelpLabel": "Ayuda sobre modelo de IA",
  "agent.refreshModels": "Actualizar modelos",
  "agent.modelsCount": "{chat} de chat · {voice} de voz",
  "agent.modelMissing":
    "El modelo guardado no aparece en la lista actual de Groq. Verifique si aún existe antes de probar.",
  "agent.modelTip":
    "Consejo: `openai/gpt-oss-20b` responde más rápido; `openai/gpt-oss-120b` es más capaz en comandos complejos.",
  "agent.fallbackLabel": "Modelo secundario (límite de uso)",
  "agent.fallbackPlaceholder": "Automático",
  "agent.fallbackHint":
    "Se usa solo cuando el modelo principal alcanza el límite del proveedor. Déjelo vacío para que el sistema elija automáticamente.",
  "agent.transcriptionLabel": "Modelo de transcripción (voz)",
  "agent.transcriptionHint":
    "Modelo Whisper usado para transcribir los audios de los comandos de voz. Está separado del modelo de conversación.",
  "agent.transcriptionMissing":
    "El modelo de transcripción guardado no aparece en la lista actual de Groq.",
  "agent.keyLabel": "Clave de Groq",
  "agent.keyHint":
    "La clave queda cifrada en la base, nunca se muestra de nuevo y solo el Dueño puede cambiarla. El mensaje del cliente pasa por pseudonimización antes de ir al proveedor.",
  "agent.keyHelpLabel": "Ayuda sobre la clave de Groq",
  "agent.keyPlaceholderSaved": "•••••••• (clave guardada)",
  "agent.keyNote":
    "La clave queda cifrada en la base y nunca es devuelta por la API. El mensaje del cliente se envía a Groq; use con base legal de tratamiento de datos.",
  "agent.testing": "Probando…",
  "agent.testConnection": "Probar conexión",
  "agent.removeSavedKey": "Eliminar clave guardada",
  "agent.saveKeyBeforeTest": "Guarde la clave antes de probar la conexión.",
  "agent.testSuccess":
    "Groq OK · {model} · {latency} ms · respuesta “{reply}”",
  "agent.noCostNote":
    "Modo sin costo: respuestas deterministas, sin enviar datos a proveedores externos.",
  "agent.removeGroqKey": "Eliminar clave guardada de Groq",
  "agent.personaTitle": "Persona y conocimiento",
  "agent.personaSubtitle":
    "Se usan tanto en el modo determinista como en Groq.",
  "agent.nameLabel": "Nombre del agente",
  "agent.toneLabel": "Tono de voz",
  "agent.toneWarm": "Cálido",
  "agent.toneFormal": "Formal",
  "agent.toneCasual": "Desenfadado",
  "agent.toneDirect": "Directo y objetivo",
  "agent.welcomeLabel": "Saludo personalizado",
  "agent.welcomePlaceholder":
    "Ej.: ¡Hola! Soy Bia de Studio. ¿Cómo puedo ayudar?",
  "agent.knowledgeLabel": "Base de conocimiento y reglas",
  "agent.knowledgePlaceholder":
    "Dirección, servicios, convenios, observaciones del negocio…",
  "agent.cancellationLabel": "Política de cancelación y retraso",
  "agent.addressLabel": "Dirección y estacionamiento",
  "agent.upsellLabel": "Sugerencia de upsell",
  "agent.upsellPlaceholder":
    "Ej.: Al reservar un corte, sugerir hidratación.",
  "agent.save": "Guardar agente e IA",
  "agent.modelsLoadError": "No se pudieron cargar los modelos de Groq.",
  "agent.testError": "Error al probar la conexión con Groq.",

  "automations.title": "Automatizaciones",
  "automations.subtitle":
    "Confirmaciones, recordatorios, posatención y recuperación de clientes por WhatsApp.",
  "automations.refresh": "Actualizar",
  "automations.runNow": "Ejecutar ahora",
  "automations.running": "Ejecutando…",
  "automations.optOutNote":
    "Los clientes con opt-out de WhatsApp o con automatizaciones pausadas tienen las ejecuciones ignoradas (SKIPPED), sin enviar mensajes.",
  "automations.rulesTitle": "Reglas de relación",
  "automations.loadingRules": "Cargando reglas…",
  "automations.active": "Activa",
  "automations.inactive": "Inactiva",
  "automations.variablesLabel": "Variables:",
  "automations.saveRule": "Guardar regla",
  "automations.recentRuns": "Ejecuciones recientes",
  "automations.noRuns": "Ninguna ejecución registrada.",
  "automations.colRule": "Regla",
  "automations.colScheduled": "Programada",
  "automations.colStatus": "Estado",
  "automations.colSent": "Enviada",
  "automations.colError": "Error",
  "automations.ruleFallback": "Regla",
  "automations.birthdayTitle": "Crédito de cumpleaños",
  "automations.birthdayLabel": "Valor del crédito (R$)",
  "automations.birthdayHint":
    "Crédito generado 1 vez al año para cumpleañeros de los próximos 7 días, válido por 30 días. Clientes sin opt-in, pausados o bloqueados no reciben el mensaje.",
  "automations.birthdayHelpLabel": "Ayuda sobre crédito de cumpleaños",
  "automations.birthdayNote":
    "Cero desactiva la generación. La generación corre 1 vez al año por cliente y el crédito vale 30 días.",
  "automations.saveCredit": "Guardar crédito",
  "automations.trigger.BOOKING_CONFIRMATION": "Confirmación inmediata",
  "automations.trigger.REMINDER_24H": "Recordatorio 24h",
  "automations.trigger.REMINDER_2H": "Recordatorio 2h",
  "automations.trigger.CHECKIN_REMINDER": "Recordatorio de check-in",
  "automations.trigger.POST_SERVICE": "Posatención",
  "automations.trigger.WINBACK_60D": "Recuperación 60 días",
  "automations.trigger.BIRTHDAY": "Cumpleaños",
  "automations.status.PENDING": "Pendiente",
  "automations.status.SENT": "Enviado",
  "automations.status.SKIPPED": "Ignorado",
  "automations.status.FAILED": "Falló",
  "automations.loadError": "Error al cargar automatizaciones.",
  "automations.ruleSaved": 'Automatización "{name}" guardada.',
  "automations.saveRuleError": "Error al guardar automatización.",
  "automations.runSummary":
    "{processed} procesada(s): {sent} enviada(s), {failed} fallo(s), {skipped} ignorada(s).",
  "automations.runError": "Error al ejecutar automatizaciones.",

  "whatsapp.title": "WhatsApp",
  "whatsapp.subtitle":
    "Conecte el número de la propia clínica mediante Embedded Signup de Meta. El cobro de los mensajes queda en la cuenta Meta de la clínica, no en Sora.",
  "whatsapp.connected": "conectado",
  "whatsapp.disconnected": "desconectado",
  "whatsapp.loading": "Cargando conexión…",
  "whatsapp.serverNotConfiguredTitle":
    "Integración aún no configurada en el servidor",
  "whatsapp.serverNotConfiguredText":
    "El administrador de Sora debe definir el App ID, el Config ID de Embedded Signup y el App Secret de Meta. Mientras tanto, use el simulador de SORA IA para validar el flujo gratis.",
  "whatsapp.connectionTitle": "Conexión de la clínica",
  "whatsapp.tokenNote": "Token almacenado cifrado y nunca mostrado.",
  "whatsapp.pinLabel": "PIN de verificación en dos pasos (6 dígitos)",
  "whatsapp.pinHint":
    "PIN exigido por Meta al registrar el número en Cloud API. Guárdelo; no se muestra de nuevo y se pedirá en verificaciones futuras.",
  "whatsapp.pinHelpLabel": "Ayuda sobre PIN de WhatsApp",
  "whatsapp.pinHelp":
    "Usted define este PIN ahora. Se usará en el registro del número en Cloud API; guárdelo para la verificación en dos pasos.",
  "whatsapp.quality": "Calidad",
  "whatsapp.phoneNumberId": "ID del número de teléfono",
  "whatsapp.registration": "Registro Cloud API",
  "whatsapp.connectedAt": "Conectado el",
  "whatsapp.registrationFailedTitle":
    "Registro en Cloud API no confirmado",
  "whatsapp.registrationFailedFallback":
    "Meta rechazó el registro del número.",
  "whatsapp.registrationFailedNote":
    "Si el número ya estaba registrado, el envío puede funcionar de todos modos. De lo contrario, reconecte con otro PIN.",
  "whatsapp.reconnecting": "Conectando…",
  "whatsapp.reconnect": "Reconectar número",
  "whatsapp.disconnect": "Desconectar",
  "whatsapp.ownerOnlyReconnect":
    "Solo el propietario puede reconectar o desconectar.",
  "whatsapp.noneConnected":
    "Ningún número conectado. Al conectar, SORA IA pasa a responder en el WhatsApp real de la clínica y los recordatorios usan el número de la propia clínica.",
  "whatsapp.openingMeta": "Abriendo Meta…",
  "whatsapp.connect": "Conectar WhatsApp",
  "whatsapp.askOwner":
    "Pida al propietario de la clínica que conecte el número.",
  "whatsapp.howItWorksTitle": "Cómo funciona",
  "whatsapp.howItWorksSubtitle":
    "Modelo Tech Provider: cada clínica usa su propia cuenta Meta.",
  "whatsapp.step1Before": "El propietario hace clic en",
  "whatsapp.step1After": "e inicia sesión en Meta.",
  "whatsapp.step2":
    "Meta pide la creación o selección de WhatsApp Business y del número de la clínica, además de su tarjeta para las tarifas.",
  "whatsapp.step3":
    "Sora inscribe la app en el WABA, cifra el token y activa SORA IA en ese número.",
  "whatsapp.isolationNoteBefore":
    "El número queda aislado por clínica: bloqueos, calidad y costos de una no afectan a las otras. Para probar sin Meta, use el",
  "whatsapp.simulatorLink": "simulador de SORA IA",
  "whatsapp.registration.REGISTERED": "registrado",
  "whatsapp.registration.FAILED": "no confirmado",
  "whatsapp.registration.PENDING": "pendiente",
  "whatsapp.registration.SKIPPED": "no se aplica",
  "whatsapp.loadError": "Error al cargar la conexión WhatsApp.",
  "whatsapp.cancelledStep": "Conexión cancelada en el paso {step}.",
  "whatsapp.cancelled": "Conexión con Meta cancelada.",
  "whatsapp.metaRefused": "Meta rechazó: {message}",
  "whatsapp.metaSignupError":
    "Meta reportó un error en Embedded Signup.",
  "whatsapp.metaMissingNumber":
    "Meta no devolvió el número. Revise Embedded Signup en el panel de Meta.",
  "whatsapp.metaOnlyWaba":
    "Meta completó el flujo sin un número de teléfono. En la ventana, seleccione o registre un número de WhatsApp Business e inténtelo de nuevo.",
  "whatsapp.metaMissingSession":
    "Meta completó el inicio de sesión, pero no devolvió los datos del número (WABA/número). Verifique el dominio autorizado en Meta e inténtelo de nuevo.",
  "whatsapp.metaMissingCode":
    "Meta devolvió los datos del número, pero no completó el inicio de sesión. Inténtelo de nuevo.",
  "whatsapp.connectedRegistered":
    "WhatsApp conectado y número registrado en Cloud API.",
  "whatsapp.connectedUnregistered":
    "WhatsApp conectado. El registro en Cloud API no fue confirmado; vea el aviso abajo.",
  "whatsapp.connectError": "Error al conectar WhatsApp.",
  "whatsapp.pinRequired": "Defina un PIN de 6 dígitos antes de conectar.",
  "whatsapp.loginNotCompleted": "Inicio de sesión en Meta no completado.",
  "whatsapp.loginError": "Error al abrir el inicio de sesión de Meta.",
  "whatsapp.disconnectConfirm":
    "¿Desconectar WhatsApp? El número deja de recibir mensajes de SORA IA.",
  "whatsapp.disconnectedNotice": "WhatsApp desconectado.",
  "whatsapp.disconnectError": "Error al desconectar WhatsApp.",
  "whatsapp.connectionType": "Tipo de conexión",
  "whatsapp.testMode": "Homologación (número de prueba Meta)",
  "whatsapp.embeddedSignupMode": "Embedded Signup",
  "whatsapp.testTitle": "Homologación — número de prueba Meta",
  "whatsapp.testSubtitle":
    "Conexión de desarrollo usando el número de prueba de Meta, sin Embedded Signup. Solo para homologación; no es la conexión de producción.",
  "whatsapp.testHint":
    "En el panel de Meta, abra Casos de uso > Conectar con clientes por WhatsApp > Paso 1. Pruébelo, copie el Phone Number ID, el ID de la cuenta de mensajes (WABA) y genere un token de acceso. Agregue y verifique su celular como destinatario de prueba. El token se cifra en el servidor y nunca se vuelve a mostrar; esta conexión reemplaza la actual de la clínica.",
  "whatsapp.testPhoneNumberId": "Phone Number ID del número de prueba",
  "whatsapp.testWabaId": "ID de la cuenta de mensajes (WABA)",
  "whatsapp.testAccessToken": "Token de acceso de Meta",
  "whatsapp.testConnect": "Conectar número de prueba",
  "whatsapp.testConnecting": "Conectando número de prueba…",
  "whatsapp.testConnected":
    "Número de prueba conectado en modo de homologación.",
  "whatsapp.testConnectError": "Error al conectar el número de prueba.",
  "whatsapp.testFieldsRequired":
    "Informe Phone Number ID, WABA ID y token de acceso válidos.",
  "whatsapp.sdkUnavailable": "SDK de Facebook no disponible.",
  "whatsapp.sdkLoadError": "No se pudo cargar el SDK de Meta.",

  "privacy.title": "Datos y privacidad",
  "privacy.subtitle":
    "Perfil del negocio y portabilidad de los datos de la clínica.",
  "privacy.businessProfileTitle": "Perfil del negocio",
  "privacy.businessProfileNote":
    "El perfil lo define el administrador del sistema en la consola maestra y controla los módulos clínicos mostrados.",
  "privacy.profile.MEDICAL_CLINIC": "Clínica médica",
  "privacy.profile.AESTHETICS": "Clínica de estética",
  "privacy.profile.PODOLOGY": "Podología",
  "privacy.profile.SALON": "Salón de belleza",
  "privacy.profile.BARBERSHOP": "Barbería",
  "privacy.profile.GENERAL": "Multiservicios",
  "privacy.portabilityTitle": "Portabilidad LGPD",
  "privacy.portabilitySubtitle":
    "Descargue un JSON con clientes, agenda, finanzas, historiales, consentimientos, créditos y catálogo.",
  "privacy.generating": "Generando…",
  "privacy.exportButton": "Exportar datos (LGPD)",
  "privacy.ownerOnly": "Exportación exclusiva del dueño/gestor.",
  "privacy.exported": "Exportación LGPD generada.",
  "privacy.exportError": "Error al exportar datos.",

  "ai.brand": "SORA IA",
  "ai.title": "SORA IA y Conversaciones",
  "ai.subtitle":
    "Resumen del atendiente virtual, historial de WhatsApp y escalamiento a humano.",
  "ai.configureAgent": "Configurar agente",
  "ai.status.OPEN": "SORA IA",
  "ai.status.HUMAN": "Atención humana",
  "ai.status.CLOSED": "Cerrada",
  "ai.intent.booking": "Reserva",
  "ai.intent.my_appointments": "Mis citas",
  "ai.intent.prices": "Precios",
  "ai.intent.human": "Escalado a humano",
  "ai.intent.takeover": "Atención humana",
  "ai.intent.greeting": "Saludo",
  "ai.intent.guardrail": "Guardrail",
  "ai.intent.fallback": "Duda",
  "ai.intent.approval": "Aprobación",
  "ai.intent.policy": "Política",
  "ai.intent.location": "Dirección",
  "ai.filter.ALL": "Todas",
  "ai.filter.APPROVAL": "Aprobaciones",
  "ai.filter.OPEN": "SORA IA",
  "ai.filter.HUMAN": "Humano",
  "ai.filter.CLOSED": "Cerradas",
  "ai.statAgentLabel": "Agente",
  "ai.statAgentNote": "Atención automática 24/7",
  "ai.statOpenLabel": "Conversaciones abiertas",
  "ai.statOpenNote": "Atendidas por SORA IA",
  "ai.statHumanLabel": "Necesitan un humano",
  "ai.statHumanNote": "Esperando al equipo",
  "ai.statApprovalsLabel": "Aprobaciones",
  "ai.statApprovalsNote": "Excepciones esperando decisión",
  "ai.statMessagesLabel": "Mensajes hoy",
  "ai.statMessagesNote": "{count} reserva(s) hoy",
  "ai.commandTitle": "Central de Comandos",
  "ai.commandSubtitle":
    "Hable o escriba. SORA IA consulta la agenda, prepara acciones y pide su confirmación antes de ejecutar.",
  "ai.commandLabel": "Comando",
  "ai.commandPlaceholder":
    "Ej.: ¿cuál es la agenda de mañana? / encaje a María con Juan mañana a las 15h / genere el resumen financiero del mes",
  "ai.stopRecording": "Detener grabación",
  "ai.transcribing": "Transcribiendo…",
  "ai.recordAudio": "Grabar audio",
  "ai.cancel": "Cancelar",
  "ai.consulting": "Consultando…",
  "ai.sendCommand": "Enviar comando",
  "ai.newConversation": "Nueva conversación",
  "ai.pendingActions": "Acciones esperando confirmación",
  "ai.confirm": "Confirmar",
  "ai.simulatorTitle": "Simulador de WhatsApp",
  "ai.simulatorSubtitle":
    "Pruebe el flujo ahora, sin registro en Meta y sin enviar un mensaje real.",
  "ai.simulatorMock": "mock",
  "ai.phoneLabel": "Teléfono",
  "ai.messageLabel": "Mensaje",
  "ai.simMessagePlaceholder": "Hola, quiero reservar un horario",
  "ai.simulating": "Simulando…",
  "ai.sendSimulation": "Enviar simulación",
  "ai.simulatorHint":
    "Use un teléfono existente para probar “mis citas” o uno nuevo para probar saludo, precios y enlace mágico.",
  "ai.conversationsTitle": "Conversaciones",
  "ai.loading": "Cargando…",
  "ai.noConversations": "Ninguna conversación en este filtro.",
  "ai.approvalPending": "Aprobación pendiente",
  "ai.noMessages": "Sin mensajes",
  "ai.birthdaysTitle": "Cumpleaños (7 días)",
  "ai.birthdayToday": "hoy",
  "ai.birthdayInDays": "en {days}d",
  "ai.noBirthdays": "Ningún cumpleaños próximo.",
  "ai.creditsTitle": "Créditos generados",
  "ai.generating": "Generando…",
  "ai.generateCredits": "Generar créditos",
  "ai.creditValidUntil": "válido hasta {date} · usado {amount}",
  "ai.noCredits":
    "Ningún crédito generado este año. Configure el valor en Configuración.",
  "ai.selectConversation":
    "Seleccione una conversación para ver el historial.",
  "ai.approveException": "Aprobar excepción",
  "ai.takeover": "Asumir conversación",
  "ai.close": "Cerrar",
  "ai.needsApproval": "Necesita aprobación",
  "ai.approvalFallback": "Excepción solicitada por el cliente.",
  "ai.replyAria": "Respuesta",
  "ai.replyPlaceholder": "Escriba una respuesta como recepción…",
  "ai.sending": "Enviando…",
  "ai.send": "Enviar",
  "ai.closedNote":
    "Conversación cerrada. El historial permanece disponible.",
  "ai.mockNote":
    "Canal mock: el envío real por WhatsApp y el LLM (PydanticAI) llegan en la integración final. Las respuestas actuales son deterministas y pasan por los guardrails Zero-Leak.",
  "ai.loadError": "Error al cargar la central.",
  "ai.openConversationError": "Error al abrir conversación.",
  "ai.takeoverNotice": "Atención asumida por el equipo.",
  "ai.takeoverError": "Error al asumir conversación.",
  "ai.approveNotice":
    "Excepción aprobada y conversación devuelta a SORA IA.",
  "ai.approveError": "Error al aprobar excepción.",
  "ai.simulateNotice": "Mensaje simulado y conversación actualizada.",
  "ai.simulateError": "Error al simular mensaje.",
  "ai.commandError": "No se pudo ejecutar el comando.",
  "ai.confirmError": "No se pudo confirmar la acción.",
  "ai.audioUnsupported":
    "Su navegador no admite grabación de audio.",
  "ai.recordError": "Error en la grabación de audio. Inténtelo de nuevo.",
  "ai.audioEmpty": "El audio grabado quedó vacío. Inténtelo de nuevo.",
  "ai.transcribeError": "No se pudo transcribir el audio.",
  "ai.micError": "No se pudo acceder al micrófono.",
  "ai.sendError": "Error al enviar mensaje.",
  "ai.closeNotice": "Conversación cerrada.",
  "ai.closeError": "Error al cerrar conversación.",
  "ai.creditsCreated": "{count} crédito(s) generado(s) · R$ {amount}",
  "ai.noNewBirthdays": "Ningún cumpleañero nuevo para acreditar.",
  "ai.creditsError": "Error al generar créditos de cumpleaños.",
  "ai.restricted": "Solo dueño o administrador accede a SORA IA.",

  "public.status.SCHEDULED": "Agendado",
  "public.status.PENDING_DEPOSIT": "Esperando señal",
  "public.status.CONFIRMED": "Confirmado",
  "public.status.CANCELLED": "Cancelado",
  "public.status.EXPIRED": "Expirado",
  "public.status.COMPLETED": "Completado",
  "public.status.NO_SHOW": "No asistió",
  "public.contextLoadError":
    "No se pudo abrir la agenda de la clínica.",
  "public.slotsLoadError":
    "No se pudieron cargar los horarios. Inténtelo de nuevo.",
  "public.fillRequired":
    "Elija el servicio, el profesional, el horario e ingrese su nombre.",
  "public.bookingError":
    "No se pudo completar la reserva. Inténtelo de nuevo.",
  "public.confirmSuccess": "Reserva confirmada.",
  "public.confirmError": "No se pudo confirmar la cita.",
  "public.cancelConfirm": "¿Cancelar la cita de {service}?",
  "public.cancelSuccess": "Cita cancelada.",
  "public.cancelError": "No se pudo cancelar la cita.",
  "public.chooseNewSlot": "Elija un nuevo horario.",
  "public.rescheduleSuccess": "Cita reprogramada.",
  "public.rescheduleError": "No se pudo reprogramar la cita.",
  "public.nameBeforePlan": "Ingrese su nombre antes de suscribirse al plan.",
  "public.planActivated": "¡Plan {plan} activado!",
  "public.planActivatedGeneric": "¡Plan activado!",
  "public.planError":
    "No se pudo contratar el plan. Inténtelo de nuevo.",
  "public.paymentExpired":
    "El pago expiró. Elija un nuevo horario.",
  "public.pixConfirmError":
    "No se pudo confirmar el Pix. Inténtelo de nuevo.",
  "public.quotaUsed":
    "Se utilizó la cuota de su plan en esta cita.",
  "public.depositNote":
    "Pague la señal para confirmar su horario. Sin el pago, se libera después de 10 minutos.",
  "public.greeting": "¡Hola, {name}!",
  "public.heroTitle": "Reserve su horario",
  "public.bookingSubtitle":
    "Elija el servicio, el profesional y un horario disponible. Toma menos de un minuto.",
  "public.noSelfAppointments":
    "Aún no tiene citas aquí.",
  "public.planQuotaUsed": "Cuota del plan utilizada",
  "public.checkedInAt": "Check-in realizado a las {time}",
  "public.pendingDeposit": "Señal pendiente: {amount}",
  "public.checkIn": "Hacer check-in",
  "public.newDate": "Nueva fecha",
  "public.newDateAria": "Nueva fecha de la cita",
  "public.noRescheduleSlots": "Ningún horario disponible este día.",
  "public.pixQrAlt": "Código QR Pix",
  "public.planUsesPerCycle": "{count}x por ciclo",
  "public.billingMonthly": "por mes",
  "public.billingQuarterly": "por trimestre",
};

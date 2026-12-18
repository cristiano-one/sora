import {
  enUS as operationsEnUS,
  esES as operationsEsES,
  ptBR as operationsPtBR,
} from "./i18n/dict-operations";
import {
  enUS as catalogFinanceEnUS,
  esES as catalogFinanceEsES,
  ptBR as catalogFinancePtBR,
} from "./i18n/dict-catalog-finance";
import {
  enUS as settingsAiEnUS,
  esES as settingsAiEsES,
  ptBR as settingsAiPtBR,
} from "./i18n/dict-settings-ai";
import {
  enUS as authLandingEnUS,
  esES as authLandingEsES,
  ptBR as authLandingPtBR,
} from "./i18n/dict-auth-landing";
import {
  enUS as navHintsEnUS,
  esES as navHintsEsES,
  ptBR as navHintsPtBR,
} from "./i18n/dict-nav-hints";

export type Locale = "pt-BR" | "en-US" | "es-ES";

export const LOCALE_STORAGE_KEY = "sora.locale";
export const DEFAULT_LOCALE: Locale = "pt-BR";

export const LOCALES: { code: Locale; label: string; shortLabel: string }[] = [
  { code: "pt-BR", label: "Português (Brasil)", shortLabel: "PT" },
  { code: "en-US", label: "English (US)", shortLabel: "EN" },
  { code: "es-ES", label: "Español (España)", shortLabel: "ES" },
];

const ptBR: Record<string, string> = {
  "app.tagline": "Painel de gestão",
  "common.saving": "Salvando…",
  "common.save": "Salvar",
  "common.back": "Voltar",
  "common.loading": "Carregando…",
  "common.error": "Falha ao concluir a ação.",
  "common.select": "Selecione",
  "settings.loading": "Carregando configurações…",
  "settings.restricted": "Acesso restrito a gestores e administradores.",
  "settings.saved": "Configurações salvas.",
  "settings.loadError": "Falha ao carregar configurações.",
  "settings.saveError": "Falha ao salvar configurações.",
  "login.title": "Entrar no painel",
  "login.subtitle":
    "Acesse com o slug da sua clínica. Este é um preview do fluxo real de autenticação (JWT + refresh no Redis).",
  "login.clinic": "Clínica (slug)",
  "login.clinicPlaceholder": "ex.: minha-clinica",
  "login.email": "E-mail",
  "login.emailPlaceholder": "voce@clinica.com",
  "login.password": "Senha",
  "login.submit": "Entrar",
  "login.submitting": "Entrando…",
  "login.error": "Credenciais inválidas. Confira clínica, e-mail e senha.",
  "login.forgot": "Esqueci minha senha",
  "login.createAccount": "Criar minha conta",
  "login.demo": "Demo local:",
  "nav.section.overview": "Visão geral",
  "nav.section.operation": "Operação",
  "nav.section.management": "Gestão",
  "nav.dashboard": "Painel",
  "nav.agenda": "Agenda",
  "nav.clientes": "Clientes",
  "nav.minha-comissao": "Minha comissão",
  "nav.comandas": "Comandas",
  "nav.sala-de-espera": "Sala de espera (TV)",
  "nav.pagamentos": "Sinais Pix",
  "nav.catalogo": "Catálogo",
  "nav.catalogo.servicos": "Serviços",
  "nav.catalogo.pacotes": "Pacotes",
  "nav.estoque": "Produtos & estoque",
  "nav.equipe": "Equipe",
  "nav.comissoes": "Regras de comissão",
  "nav.assinaturas": "Assinaturas",
  "nav.assinaturas.assinantes": "Assinantes",
  "nav.assinaturas.planos": "Planos",
  "nav.assinaturas.contratar": "Contratar para cliente",
  "nav.assinaturas.novo-plano": "Novo plano",
  "nav.financeiro": "Financeiro",
  "nav.financeiro.fluxo-caixa": "Fluxo de caixa",
  "nav.financeiro.dre": "DRE",
  "nav.financeiro.lancamentos": "Lançamentos",
  "nav.financeiro.contas": "Contas e caixa",
  "nav.financeiro.comissoes": "Comissões",
  "nav.financeiro.folha": "Folha & pró-labore",
  "nav.financeiro.dizimo": "Dízimo & oferta",
  "nav.financeiro.vendas": "Vendas",
  "nav.sora-ia": "SORA IA",
  "nav.configuracoes": "Configurações",
  "nav.configuracoes.aparencia": "Aparência",
  "nav.configuracoes.agenda": "Agenda & score",
  "nav.configuracoes.agente": "Agente SORA IA",
  "nav.configuracoes.whatsapp": "WhatsApp",
  "nav.configuracoes.financeiro": "Financeiro",
  "nav.configuracoes.automacoes": "Automações",
  "nav.configuracoes.dados": "Dados & LGPD",
  "nav.logout": "Sair",
  "role.OWNER": "Dono / Gestor",
  "role.ADMIN": "Administrador",
  "role.COLLABORATOR": "Colaborador",
  "appearance.title": "Aparência",
  "appearance.subtitle":
    "Cor principal e idioma aplicados ao painel e ao link público da clínica.",
  "appearance.languageTitle": "Idioma do sistema",
  "appearance.languageDescription":
    "Define o idioma padrão desta clínica no painel, no link público e nas novas sessões.",
  "appearance.languageLabel": "Idioma",
  "appearance.languageHint":
    "O padrão continua sendo Português (Brasil). A preferência fica salva na clínica e também neste navegador.",
  "appearance.saveLanguage": "Salvar idioma",
  "appearance.displayModeTitle": "Modo de exibição",
  "appearance.displayModeDescription":
    "Escolha como o painel, o login e as páginas públicas devem aparecer neste navegador.",
  "appearance.modeAuto": "Automático (sistema)",
  "appearance.modeAutoDescription": "Acompanha o modo escuro do aparelho.",
  "appearance.modeLight": "Claro",
  "appearance.modeLightDescription": "Usa sempre o tema claro.",
  "appearance.modeDark": "Escuro",
  "appearance.modeDarkDescription": "Usa sempre o tema escuro.",
  "appearance.modeHint":
    "A preferência fica salva neste navegador. No modo automático, a interface segue o tema claro ou escuro configurado no sistema operacional.",
  "appearance.systemThemeTitle": "Tema do sistema",
  "appearance.primaryColor": "Cor primária",
  "appearance.colorCode": "Código da cor",
  "appearance.save": "Salvar aparência",
  "appearance.previewTitle": "Prévia",
  "appearance.previewHeading": "Agende seu horário",
  "appearance.previewSubtitle": "O tema também é aplicado ao link público.",
  "commissions.title": "Regras de comissão",
  "commissions.subtitle":
    "A regra mais específica vence: override do profissional + serviço/produto → padrão do serviço/produto → padrão do profissional → padrão da empresa. Os níveis não somam. Produto só entra na conta quando o profissional está habilitado para comissão de produtos.",
  "commissions.companyTitle": "Padrão da empresa",
  "commissions.companySubtitle":
    "Usado somente quando o profissional não tem padrão próprio nem regra específica.",
  "commissions.percent": "Comissão %",
  "commissions.base": "Base",
  "commissions.gross": "Bruto",
  "commissions.net": "Líquido (bruto - custo)",
  "commissions.companyPercentHint":
    "Percentual padrão da clínica, usado somente quando o profissional e o item não têm regra própria. Informe apenas o número (ex.: 30).",
  "commissions.baseHint":
    "Bruto calcula sobre o valor cheio do atendimento. Líquido calcula sobre o valor bruto menos o custo de insumos/serviço.",
  "commissions.saveCompany": "Salvar padrão da empresa",
  "commissions.savedCompany": "Padrão de comissão da empresa salvo.",
  "commissions.companyError": "Falha ao salvar o padrão da empresa.",
  "commissions.overrideTitle": "Override por profissional",
  "commissions.overrideSubtitle":
    "Deixe em branco para herdar. O padrão do profissional é:",
  "commissions.selectProfessional": "selecione um profissional",
  "commissions.professional": "Profissional",
  "commissions.professionalHint":
    "Selecione o profissional que receberá a regra. As regras desta tabela são específicas para ele e têm precedência sobre os padrões do item e da empresa.",
  "commissions.type": "Tipo",
  "commissions.typeHint":
    "Serviços usam o catálogo de serviços. Produtos usam itens vendáveis do estoque e só geram comissão se o profissional estiver habilitado para produtos.",
  "commissions.services": "Serviços",
  "commissions.products": "Produtos",
  "commissions.noItems": "Nenhum item cadastrado.",
  "commissions.noServices": "Nenhum serviço cadastrado.",
  "commissions.noProducts": "Nenhum produto cadastrado.",
  "commissions.item": "Item",
  "commissions.value": "Valor",
  "commissions.cost": "Custo",
  "commissions.itemDefault": "Padrão do item",
  "commissions.override": "% override",
  "commissions.overrideBase": "Base do override",
  "commissions.overrideHint":
    "Percentual específico deste profissional para este item. Digite apenas o número (ex.: 40 ou 40.00). Deixe vazio para herdar o padrão do item, do profissional ou da empresa.",
  "commissions.overrideBaseHint":
    "Só é aplicada quando existe um % override preenchido. Bruto = valor cheio; Líquido = bruto menos custo.",
  "commissions.overridePlaceholder": "herda (ex.: 40)",
  "commissions.inheritItem": "Herda do item",
  "commissions.overrideHelp":
    "% override: percentual numérico específico deste profissional para o item (ex.: 40 ou 40.00). Deixe vazio para herdar o padrão do item, do profissional ou da empresa. A base só é aplicada quando existe um override: Bruto = valor cheio; Líquido = bruto menos custo.",
  "commissions.saveOverrides": "Salvar overrides",
  "commissions.savedRules": "Regras de comissão salvas.",
  "commissions.rulesError": "Falha ao salvar as regras.",
  "commissions.rulesLoadError": "Falha ao carregar as regras do profissional.",
  "commissions.saveRowHint":
    "Campos vazios removem o override e voltam a herdar a regra menos específica.",
  "commission.gross": "BRUTO",
  "commission.net": "LÍQUIDO",
  "commission.noDefault": "sem padrão próprio",
  "commission.products": "produtos",
  "commission.yes": "sim",
  "commission.no": "não",
  "public.brandTag": "Agendamento online",
  "public.invalidTitle": "Link inválido ou expirado",
  "public.invalidMessage":
    "Este link é inválido ou expirou. Peça um novo link para a clínica no WhatsApp.",
  "public.loading": "Carregando a agenda da clínica…",
  "public.loadErrorTitle": "Não foi possível abrir a agenda",
  "public.loadErrorFallback":
    "Tente novamente em instantes ou fale com a clínica.",
  "public.paymentTag": "Pagamento Pix",
  "public.payDepositTitle": "Pague o sinal",
  "public.activatePlanTitle": "Ative seu plano",
  "public.payDepositSubtitle":
    "Escaneie o QR Code ou copie o código Pix. A confirmação libera o seu horário.",
  "public.activatePlanSubtitle":
    "Escaneie o QR Code ou copie o código Pix. A confirmação libera as cotas do plano.",
  "public.copyPix": "Copiar código Pix",
  "public.pixCopied": "Código Pix copiado",
  "public.pixExpires":
    "Expira às {time}. Depois disso, o horário volta a ficar disponível.",
  "public.simulatePix": "Simular pagamento Pix",
  "public.confirming": "Confirmando…",
  "public.back": "Voltar",
  "public.demoNote":
    "Ambiente de demonstração: o botão acima simula a confirmação do Pix. Na produção, o gateway confirma via webhook.",
  "public.reservedTitle": "Horário reservado!",
  "public.reservedDeposit":
    "Seu horário está reservado aguardando o sinal.",
  "public.reservedSuccess": "Seu agendamento foi registrado com sucesso.",
  "public.service": "Serviço",
  "public.professional": "Profissional",
  "public.date": "Data",
  "public.time": "Horário",
  "public.status": "Status",
  "public.deposit": "Sinal",
  "public.payDeposit": "Pagar sinal",
  "public.keepInfo":
    "Guarde estas informações. Para remarcar, fale com a recepção da clínica.",
  "public.newBooking": "Fazer outro agendamento",
  "public.bookingTitle": "Agendar horário",
  "public.stepService": "1. Serviço",
  "public.stepProfessional": "2. Profissional",
  "public.stepDateTime": "3. Data e horário",
  "public.stepDetails": "4. Seus dados",
  "public.stepPlans": "5. Clube de assinatura e créditos",
  "public.onlyAvailable": "Único disponível",
  "public.anyProfessional": "Qualquer profissional",
  "public.anyProfessionalHint": "Mais horários disponíveis",
  "public.anyProfessionalNote":
    "Vamos reservar com o primeiro profissional livre nesse horário.",
  "public.chooseDate": "Escolha uma data",
  "public.loadingSlots": "Buscando horários livres…",
  "public.noSlots":
    "Nenhum horário livre neste dia. Tente outra data.",
  "public.fullName": "Nome completo",
  "public.fullNamePlaceholder": "Como devemos chamar você?",
  "public.reserving": "Reservando…",
  "public.confirmBooking": "Confirmar agendamento",
  "public.consentNote":
    "Ao confirmar, você concorda com o contato da clínica sobre este agendamento.",
  "public.noOnlineSlots":
    "A clínica ainda não disponibilizou horários para agendamento online.",
  "public.subscribe": "Assinar",
  "public.subscribing": "Abrindo…",
  "public.activeUntil": "Ativo até {date}",
  "public.quotaRemaining": "{remaining} de {total} restantes",
  "public.quotaNote":
    "Ao agendar um serviço com cota disponível, ela é usada automaticamente e o sinal é dispensado.",
  "public.activeCredits": "Créditos ativos",
  "public.birthdayCredit": "Crédito de aniversário",
  "public.validUntil": "válido até {date}",
  "public.myAppointments": "Meus agendamentos",
  "public.confirm": "Confirmar",
  "public.cancel": "Cancelar",
  "public.reschedule": "Reagendar",
  "public.confirmReschedule": "Confirmar novo horário",
  "public.rescheduling": "Reagendando…",
};

const enUS: Record<string, string> = {
  "app.tagline": "Management panel",
  "common.saving": "Saving…",
  "common.save": "Save",
  "common.back": "Back",
  "common.loading": "Loading…",
  "common.error": "Could not complete the action.",
  "common.select": "Select",
  "settings.loading": "Loading settings…",
  "settings.restricted": "Restricted to owners and administrators.",
  "settings.saved": "Settings saved.",
  "settings.loadError": "Could not load settings.",
  "settings.saveError": "Could not save settings.",
  "login.title": "Sign in to the panel",
  "login.subtitle":
    "Use your clinic slug to sign in. This is a preview of the real authentication flow (JWT + Redis refresh).",
  "login.clinic": "Clinic (slug)",
  "login.clinicPlaceholder": "e.g. my-clinic",
  "login.email": "Email",
  "login.emailPlaceholder": "you@clinic.com",
  "login.password": "Password",
  "login.submit": "Sign in",
  "login.submitting": "Signing in…",
  "login.error": "Invalid credentials. Check clinic, email and password.",
  "login.forgot": "Forgot my password",
  "login.createAccount": "Create my account",
  "login.demo": "Local demo:",
  "nav.section.overview": "Overview",
  "nav.section.operation": "Operations",
  "nav.section.management": "Management",
  "nav.dashboard": "Dashboard",
  "nav.agenda": "Schedule",
  "nav.clientes": "Clients",
  "nav.minha-comissao": "My commission",
  "nav.comandas": "Sales slips",
  "nav.sala-de-espera": "Waiting room (TV)",
  "nav.pagamentos": "Pix deposits",
  "nav.catalogo": "Catalog",
  "nav.catalogo.servicos": "Services",
  "nav.catalogo.pacotes": "Packages",
  "nav.estoque": "Products & stock",
  "nav.equipe": "Team",
  "nav.comissoes": "Commission rules",
  "nav.assinaturas": "Subscriptions",
  "nav.assinaturas.assinantes": "Subscribers",
  "nav.assinaturas.planos": "Plans",
  "nav.assinaturas.contratar": "Subscribe customer",
  "nav.assinaturas.novo-plano": "New plan",
  "nav.financeiro": "Finance",
  "nav.financeiro.fluxo-caixa": "Cash flow",
  "nav.financeiro.dre": "Income statement",
  "nav.financeiro.lancamentos": "Entries",
  "nav.financeiro.contas": "Accounts & cash",
  "nav.financeiro.comissoes": "Commissions",
  "nav.financeiro.folha": "Payroll",
  "nav.financeiro.dizimo": "Tithe & offering",
  "nav.financeiro.vendas": "Sales",
  "nav.sora-ia": "SORA AI",
  "nav.configuracoes": "Settings",
  "nav.configuracoes.aparencia": "Appearance",
  "nav.configuracoes.agenda": "Schedule & score",
  "nav.configuracoes.agente": "SORA AI agent",
  "nav.configuracoes.whatsapp": "WhatsApp",
  "nav.configuracoes.financeiro": "Finance",
  "nav.configuracoes.automacoes": "Automations",
  "nav.configuracoes.dados": "Data & privacy",
  "nav.logout": "Sign out",
  "role.OWNER": "Owner / Manager",
  "role.ADMIN": "Administrator",
  "role.COLLABORATOR": "Collaborator",
  "appearance.title": "Appearance",
  "appearance.subtitle":
    "Primary color and language applied to the dashboard and public clinic link.",
  "appearance.languageTitle": "System language",
  "appearance.languageDescription":
    "Sets the default language for this clinic in the panel, public link and new sessions.",
  "appearance.languageLabel": "Language",
  "appearance.languageHint":
    "Portuguese (Brazil) remains the default. The preference is saved for the clinic and this browser.",
  "appearance.saveLanguage": "Save language",
  "appearance.displayModeTitle": "Display mode",
  "appearance.displayModeDescription":
    "Choose how the panel, login and public pages appear in this browser.",
  "appearance.modeAuto": "Automatic (system)",
  "appearance.modeAutoDescription": "Follows the device dark mode.",
  "appearance.modeLight": "Light",
  "appearance.modeLightDescription": "Always uses the light theme.",
  "appearance.modeDark": "Dark",
  "appearance.modeDarkDescription": "Always uses the dark theme.",
  "appearance.modeHint":
    "The preference is saved in this browser. In automatic mode the interface follows the operating system theme.",
  "appearance.systemThemeTitle": "System theme",
  "appearance.primaryColor": "Primary color",
  "appearance.colorCode": "Color code",
  "appearance.save": "Save appearance",
  "appearance.previewTitle": "Preview",
  "appearance.previewHeading": "Book your appointment",
  "appearance.previewSubtitle": "The theme is also applied to the public link.",
  "commissions.title": "Commission rules",
  "commissions.subtitle":
    "The most specific rule wins: professional + item override → item default → professional default → company default. Levels never add up. Products only count when the professional is enabled for product commission.",
  "commissions.companyTitle": "Company default",
  "commissions.companySubtitle":
    "Used only when the professional has no own default or specific rule.",
  "commissions.percent": "Commission %",
  "commissions.base": "Base",
  "commissions.gross": "Gross",
  "commissions.net": "Net (gross - cost)",
  "commissions.companyPercentHint":
    "Company default percentage, used only when the professional and item have no own rule. Enter only the number (e.g. 30).",
  "commissions.baseHint":
    "Gross calculates on the full service value. Net calculates on gross minus material/service cost.",
  "commissions.saveCompany": "Save company default",
  "commissions.savedCompany": "Company commission default saved.",
  "commissions.companyError": "Could not save the company default.",
  "commissions.overrideTitle": "Override by professional",
  "commissions.overrideSubtitle":
    "Leave blank to inherit. The professional default is:",
  "commissions.selectProfessional": "select a professional",
  "commissions.professional": "Professional",
  "commissions.professionalHint":
    "Select the professional receiving this rule. Rules in this table are specific to them and take precedence over item and company defaults.",
  "commissions.type": "Type",
  "commissions.typeHint":
    "Services use the service catalog. Products use sellable stock items and only earn commission if the professional is enabled for products.",
  "commissions.services": "Services",
  "commissions.products": "Products",
  "commissions.noItems": "No items found.",
  "commissions.noServices": "No services found.",
  "commissions.noProducts": "No products found.",
  "commissions.item": "Item",
  "commissions.value": "Price",
  "commissions.cost": "Cost",
  "commissions.itemDefault": "Item default",
  "commissions.override": "% override",
  "commissions.overrideBase": "Override base",
  "commissions.overrideHint":
    "Specific percentage for this professional on this item. Enter only the number (e.g. 40 or 40.00). Leave blank to inherit item, professional or company defaults.",
  "commissions.overrideBaseHint":
    "Only applied when an override percentage is filled. Gross = full value; Net = gross minus cost.",
  "commissions.overridePlaceholder": "inherit (e.g. 40)",
  "commissions.inheritItem": "Inherit from item",
  "commissions.overrideHelp":
    "% override: specific numeric percentage for this professional on this item (e.g. 40 or 40.00). Leave blank to inherit item, professional or company defaults. Base only applies when an override exists: Gross = full value; Net = gross minus cost.",
  "commissions.saveOverrides": "Save overrides",
  "commissions.savedRules": "Commission rules saved.",
  "commissions.rulesError": "Could not save the rules.",
  "commissions.rulesLoadError": "Could not load the professional rules.",
  "commissions.saveRowHint":
    "Blank fields remove the override and inherit the next rule.",
  "commission.gross": "GROSS",
  "commission.net": "NET",
  "commission.noDefault": "no own default",
  "commission.products": "products",
  "commission.yes": "yes",
  "commission.no": "no",
  "public.brandTag": "Online booking",
  "public.invalidTitle": "Invalid or expired link",
  "public.invalidMessage":
    "This link is invalid or has expired. Ask the clinic for a new link on WhatsApp.",
  "public.loading": "Loading the clinic schedule…",
  "public.loadErrorTitle": "Could not open the schedule",
  "public.loadErrorFallback":
    "Try again in a moment or contact the clinic.",
  "public.paymentTag": "Pix payment",
  "public.payDepositTitle": "Pay the deposit",
  "public.activatePlanTitle": "Activate your plan",
  "public.payDepositSubtitle":
    "Scan the QR code or copy the Pix code. Confirmation releases your time slot.",
  "public.activatePlanSubtitle":
    "Scan the QR code or copy the Pix code. Confirmation releases your plan quotas.",
  "public.copyPix": "Copy Pix code",
  "public.pixCopied": "Pix code copied",
  "public.pixExpires":
    "Expires at {time}. After that, the slot becomes available again.",
  "public.simulatePix": "Simulate Pix payment",
  "public.confirming": "Confirming…",
  "public.back": "Back",
  "public.demoNote":
    "Demo environment: the button above simulates Pix confirmation. In production, the gateway confirms via webhook.",
  "public.reservedTitle": "Time slot reserved!",
  "public.reservedDeposit": "Your slot is reserved pending the deposit.",
  "public.reservedSuccess": "Your appointment was registered successfully.",
  "public.service": "Service",
  "public.professional": "Professional",
  "public.date": "Date",
  "public.time": "Time",
  "public.status": "Status",
  "public.deposit": "Deposit",
  "public.payDeposit": "Pay deposit",
  "public.keepInfo":
    "Keep this information. To reschedule, contact the clinic reception.",
  "public.newBooking": "Book another time",
  "public.bookingTitle": "Book an appointment",
  "public.stepService": "1. Service",
  "public.stepProfessional": "2. Professional",
  "public.stepDateTime": "3. Date and time",
  "public.stepDetails": "4. Your details",
  "public.stepPlans": "5. Subscription club and credits",
  "public.onlyAvailable": "Only one available",
  "public.anyProfessional": "Any professional",
  "public.anyProfessionalHint": "More available times",
  "public.anyProfessionalNote":
    "We will book the first professional available at that time.",
  "public.chooseDate": "Choose a date",
  "public.loadingSlots": "Looking for available times…",
  "public.noSlots": "No available times on this day. Try another date.",
  "public.fullName": "Full name",
  "public.fullNamePlaceholder": "What should we call you?",
  "public.reserving": "Booking…",
  "public.confirmBooking": "Confirm appointment",
  "public.consentNote":
    "By confirming, you agree to the clinic contacting you about this appointment.",
  "public.noOnlineSlots":
    "The clinic has not enabled online booking times yet.",
  "public.subscribe": "Subscribe",
  "public.subscribing": "Opening…",
  "public.activeUntil": "Active until {date}",
  "public.quotaRemaining": "{remaining} of {total} remaining",
  "public.quotaNote":
    "When booking a service with an available quota, it is used automatically and the deposit is waived.",
  "public.activeCredits": "Active credits",
  "public.birthdayCredit": "Birthday credit",
  "public.validUntil": "valid until {date}",
  "public.myAppointments": "My appointments",
  "public.confirm": "Confirm",
  "public.cancel": "Cancel",
  "public.reschedule": "Reschedule",
  "public.confirmReschedule": "Confirm new time",
  "public.rescheduling": "Rescheduling…",
};

const esES: Record<string, string> = {
  "app.tagline": "Panel de gestión",
  "common.saving": "Guardando…",
  "common.save": "Guardar",
  "common.back": "Volver",
  "common.loading": "Cargando…",
  "common.error": "No se pudo completar la acción.",
  "common.select": "Seleccione",
  "settings.loading": "Cargando configuración…",
  "settings.restricted": "Acceso restringido a dueños y administradores.",
  "settings.saved": "Configuración guardada.",
  "settings.loadError": "No se pudo cargar la configuración.",
  "settings.saveError": "No se pudo guardar la configuración.",
  "login.title": "Entrar al panel",
  "login.subtitle":
    "Acceda con el slug de su clínica. Esta es una vista previa del flujo real de autenticación (JWT + refresh en Redis).",
  "login.clinic": "Clínica (slug)",
  "login.clinicPlaceholder": "ej.: mi-clinica",
  "login.email": "Correo electrónico",
  "login.emailPlaceholder": "usted@clinica.com",
  "login.password": "Contraseña",
  "login.submit": "Entrar",
  "login.submitting": "Entrando…",
  "login.error": "Credenciales inválidas. Compruebe clínica, correo y contraseña.",
  "login.forgot": "Olvidé mi contraseña",
  "login.createAccount": "Crear mi cuenta",
  "login.demo": "Demo local:",
  "nav.section.overview": "Resumen",
  "nav.section.operation": "Operación",
  "nav.section.management": "Gestión",
  "nav.dashboard": "Panel",
  "nav.agenda": "Agenda",
  "nav.clientes": "Clientes",
  "nav.minha-comissao": "Mi comisión",
  "nav.comandas": "Comandas",
  "nav.sala-de-espera": "Sala de espera (TV)",
  "nav.pagamentos": "Señales Pix",
  "nav.catalogo": "Catálogo",
  "nav.catalogo.servicos": "Servicios",
  "nav.catalogo.pacotes": "Paquetes",
  "nav.estoque": "Productos e inventario",
  "nav.equipe": "Equipo",
  "nav.comissoes": "Reglas de comisión",
  "nav.assinaturas": "Suscripciones",
  "nav.assinaturas.assinantes": "Suscriptores",
  "nav.assinaturas.planos": "Planes",
  "nav.assinaturas.contratar": "Suscribir cliente",
  "nav.assinaturas.novo-plano": "Nuevo plan",
  "nav.financeiro": "Finanzas",
  "nav.financeiro.fluxo-caixa": "Flujo de caja",
  "nav.financeiro.dre": "Estado de resultados",
  "nav.financeiro.lancamentos": "Movimientos",
  "nav.financeiro.contas": "Cuentas y caja",
  "nav.financeiro.comissoes": "Comisiones",
  "nav.financeiro.folha": "Nómina",
  "nav.financeiro.dizimo": "Diezmo y ofrenda",
  "nav.financeiro.vendas": "Ventas",
  "nav.sora-ia": "SORA IA",
  "nav.configuracoes": "Configuración",
  "nav.configuracoes.aparencia": "Apariencia",
  "nav.configuracoes.agenda": "Agenda y puntuación",
  "nav.configuracoes.agente": "Agente SORA IA",
  "nav.configuracoes.whatsapp": "WhatsApp",
  "nav.configuracoes.financeiro": "Finanzas",
  "nav.configuracoes.automacoes": "Automatizaciones",
  "nav.configuracoes.dados": "Datos y privacidad",
  "nav.logout": "Salir",
  "role.OWNER": "Dueño / Gestor",
  "role.ADMIN": "Administrador",
  "role.COLLABORATOR": "Colaborador",
  "appearance.title": "Apariencia",
  "appearance.subtitle":
    "Color principal e idioma aplicados al panel y al enlace público de la clínica.",
  "appearance.languageTitle": "Idioma del sistema",
  "appearance.languageDescription":
    "Define el idioma predeterminado de esta clínica en el panel, el enlace público y las nuevas sesiones.",
  "appearance.languageLabel": "Idioma",
  "appearance.languageHint":
    "Portugués (Brasil) sigue siendo el valor predeterminado. La preferencia se guarda en la clínica y en este navegador.",
  "appearance.saveLanguage": "Guardar idioma",
  "appearance.displayModeTitle": "Modo de visualización",
  "appearance.displayModeDescription":
    "Elija cómo aparecen el panel, el inicio de sesión y las páginas públicas en este navegador.",
  "appearance.modeAuto": "Automático (sistema)",
  "appearance.modeAutoDescription": "Sigue el modo oscuro del dispositivo.",
  "appearance.modeLight": "Claro",
  "appearance.modeLightDescription": "Usa siempre el tema claro.",
  "appearance.modeDark": "Oscuro",
  "appearance.modeDarkDescription": "Usa siempre el tema oscuro.",
  "appearance.modeHint":
    "La preferencia se guarda en este navegador. En modo automático la interfaz sigue el tema del sistema operativo.",
  "appearance.systemThemeTitle": "Tema del sistema",
  "appearance.primaryColor": "Color principal",
  "appearance.colorCode": "Código de color",
  "appearance.save": "Guardar apariencia",
  "appearance.previewTitle": "Vista previa",
  "appearance.previewHeading": "Reserve su horario",
  "appearance.previewSubtitle": "El tema también se aplica al enlace público.",
  "commissions.title": "Reglas de comisión",
  "commissions.subtitle":
    "Gana la regla más específica: override del profesional + servicio/producto → predeterminado del servicio/producto → predeterminado del profesional → predeterminado de la empresa. Los niveles no se suman. Los productos solo cuentan cuando el profesional está habilitado para comisión de productos.",
  "commissions.companyTitle": "Predeterminado de la empresa",
  "commissions.companySubtitle":
    "Se usa solo cuando el profesional no tiene predeterminado propio ni regla específica.",
  "commissions.percent": "Comisión %",
  "commissions.base": "Base",
  "commissions.gross": "Bruto",
  "commissions.net": "Neto (bruto - costo)",
  "commissions.companyPercentHint":
    "Porcentaje predeterminado de la clínica, usado solo cuando el profesional y el artículo no tienen regla propia. Ingrese solo el número (ej.: 30).",
  "commissions.baseHint":
    "Bruto calcula sobre el valor completo del servicio. Neto calcula sobre el bruto menos el costo de insumos/servicio.",
  "commissions.saveCompany": "Guardar predeterminado de empresa",
  "commissions.savedCompany": "Predeterminado de comisión de la empresa guardado.",
  "commissions.companyError": "No se pudo guardar el predeterminado de la empresa.",
  "commissions.overrideTitle": "Override por profesional",
  "commissions.overrideSubtitle":
    "Deje en blanco para heredar. El predeterminado del profesional es:",
  "commissions.selectProfessional": "seleccione un profesional",
  "commissions.professional": "Profesional",
  "commissions.professionalHint":
    "Seleccione el profesional que recibirá la regla. Las reglas de esta tabla son específicas para él y tienen prioridad sobre los predeterminados del artículo y de la empresa.",
  "commissions.type": "Tipo",
  "commissions.typeHint":
    "Servicios usan el catálogo de servicios. Productos usan artículos vendibles del inventario y solo generan comisión si el profesional está habilitado para productos.",
  "commissions.services": "Servicios",
  "commissions.products": "Productos",
  "commissions.noItems": "Ningún artículo encontrado.",
  "commissions.noServices": "Ningún servicio encontrado.",
  "commissions.noProducts": "Ningún producto encontrado.",
  "commissions.item": "Artículo",
  "commissions.value": "Precio",
  "commissions.cost": "Costo",
  "commissions.itemDefault": "Predeterminado del artículo",
  "commissions.override": "% override",
  "commissions.overrideBase": "Base del override",
  "commissions.overrideHint":
    "Porcentaje específico de este profesional para este artículo. Ingrese solo el número (ej.: 40 o 40.00). Deje en blanco para heredar el predeterminado del artículo, del profesional o de la empresa.",
  "commissions.overrideBaseHint":
    "Solo se aplica cuando existe un % override completado. Bruto = valor completo; Neto = bruto menos costo.",
  "commissions.overridePlaceholder": "hereda (ej.: 40)",
  "commissions.inheritItem": "Hereda del artículo",
  "commissions.overrideHelp":
    "% override: porcentaje numérico específico de este profesional para el artículo (ej.: 40 o 40.00). Deje en blanco para heredar el predeterminado del artículo, del profesional o de la empresa. La base solo se aplica cuando existe un override: Bruto = valor completo; Neto = bruto menos costo.",
  "commissions.saveOverrides": "Guardar overrides",
  "commissions.savedRules": "Reglas de comisión guardadas.",
  "commissions.rulesError": "No se pudieron guardar las reglas.",
  "commissions.rulesLoadError": "No se pudieron cargar las reglas del profesional.",
  "commissions.saveRowHint":
    "Los campos vacíos eliminan el override y vuelven a heredar la regla menos específica.",
  "commission.gross": "BRUTO",
  "commission.net": "NETO",
  "commission.noDefault": "sin predeterminado propio",
  "commission.products": "productos",
  "commission.yes": "sí",
  "commission.no": "no",
  "public.brandTag": "Reserva online",
  "public.invalidTitle": "Enlace inválido o expirado",
  "public.invalidMessage":
    "Este enlace es inválido o expiró. Solicite un nuevo enlace a la clínica por WhatsApp.",
  "public.loading": "Cargando la agenda de la clínica…",
  "public.loadErrorTitle": "No se pudo abrir la agenda",
  "public.loadErrorFallback":
    "Inténtelo de nuevo en unos instantes o hable con la clínica.",
  "public.paymentTag": "Pago Pix",
  "public.payDepositTitle": "Pague la señal",
  "public.activatePlanTitle": "Active su plan",
  "public.payDepositSubtitle":
    "Escanee el código QR o copie el código Pix. La confirmación libera su horario.",
  "public.activatePlanSubtitle":
    "Escanee el código QR o copie el código Pix. La confirmación libera las cuotas del plan.",
  "public.copyPix": "Copiar código Pix",
  "public.pixCopied": "Código Pix copiado",
  "public.pixExpires":
    "Expira a las {time}. Después de eso, el horario vuelve a estar disponible.",
  "public.simulatePix": "Simular pago Pix",
  "public.confirming": "Confirmando…",
  "public.back": "Volver",
  "public.demoNote":
    "Entorno de demostración: el botón anterior simula la confirmación del Pix. En producción, la pasarela confirma mediante webhook.",
  "public.reservedTitle": "¡Horario reservado!",
  "public.reservedDeposit": "Su horario está reservado esperando la señal.",
  "public.reservedSuccess": "Su cita se registró correctamente.",
  "public.service": "Servicio",
  "public.professional": "Profesional",
  "public.date": "Fecha",
  "public.time": "Horario",
  "public.status": "Estado",
  "public.deposit": "Señal",
  "public.payDeposit": "Pagar señal",
  "public.keepInfo":
    "Guarde esta información. Para reprogramar, hable con la recepción de la clínica.",
  "public.newBooking": "Hacer otra reserva",
  "public.bookingTitle": "Reservar horario",
  "public.stepService": "1. Servicio",
  "public.stepProfessional": "2. Profesional",
  "public.stepDateTime": "3. Fecha y horario",
  "public.stepDetails": "4. Sus datos",
  "public.stepPlans": "5. Club de suscripción y créditos",
  "public.onlyAvailable": "Único disponible",
  "public.anyProfessional": "Cualquier profesional",
  "public.anyProfessionalHint": "Más horarios disponibles",
  "public.anyProfessionalNote":
    "Reservaremos con el primer profesional disponible en ese horario.",
  "public.chooseDate": "Elija una fecha",
  "public.loadingSlots": "Buscando horarios disponibles…",
  "public.noSlots": "No hay horarios disponibles este día. Pruebe otra fecha.",
  "public.fullName": "Nombre completo",
  "public.fullNamePlaceholder": "¿Cómo debemos llamarle?",
  "public.reserving": "Reservando…",
  "public.confirmBooking": "Confirmar reserva",
  "public.consentNote":
    "Al confirmar, acepta que la clínica le contacte sobre esta cita.",
  "public.noOnlineSlots":
    "La clínica aún no ha habilitado horarios para reserva online.",
  "public.subscribe": "Suscribirse",
  "public.subscribing": "Abriendo…",
  "public.activeUntil": "Activo hasta {date}",
  "public.quotaRemaining": "{remaining} de {total} restantes",
  "public.quotaNote":
    "Al reservar un servicio con cuota disponible, se usa automáticamente y se elimina la señal.",
  "public.activeCredits": "Créditos activos",
  "public.birthdayCredit": "Crédito de cumpleaños",
  "public.validUntil": "válido hasta {date}",
  "public.myAppointments": "Mis citas",
  "public.confirm": "Confirmar",
  "public.cancel": "Cancelar",
  "public.reschedule": "Reprogramar",
  "public.confirmReschedule": "Confirmar nuevo horario",
  "public.rescheduling": "Reprogramando…",
};

export const DICTIONARIES: Record<Locale, Record<string, string>> = {
  "pt-BR": {
    ...ptBR,
    ...operationsPtBR,
    ...catalogFinancePtBR,
    ...settingsAiPtBR,
    ...authLandingPtBR,
    ...navHintsPtBR,
  },
  "en-US": {
    ...enUS,
    ...operationsEnUS,
    ...catalogFinanceEnUS,
    ...settingsAiEnUS,
    ...authLandingEnUS,
    ...navHintsEnUS,
  },
  "es-ES": {
    ...esES,
    ...operationsEsES,
    ...catalogFinanceEsES,
    ...settingsAiEsES,
    ...authLandingEsES,
    ...navHintsEsES,
  },
};

export function isLocale(value: string | null | undefined): value is Locale {
  return (
    value === "pt-BR" || value === "en-US" || value === "es-ES"
  );
}

export function normalizeLocale(value: string | null | undefined): Locale {
  if (isLocale(value)) return value;
  const lower = (value ?? "").toLowerCase();
  if (lower.startsWith("en")) return "en-US";
  if (lower.startsWith("es")) return "es-ES";
  return DEFAULT_LOCALE;
}

export function readStoredLocale(): Locale {
  if (typeof window === "undefined") return DEFAULT_LOCALE;
  try {
    return normalizeLocale(
      window.localStorage.getItem(LOCALE_STORAGE_KEY),
    );
  } catch {
    return DEFAULT_LOCALE;
  }
}

export function writeStoredLocale(locale: Locale): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Preferência aplicada na sessão mesmo se o armazenamento falhar.
  }
}

export function translate(
  locale: Locale,
  key: string,
  vars?: Record<string, string | number>,
  fallback?: string,
): string {
  const template =
    DICTIONARIES[locale]?.[key] ??
    DICTIONARIES[DEFAULT_LOCALE]?.[key] ??
    fallback ??
    key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) =>
    vars[name] !== undefined ? String(vars[name]) : `{${name}}`,
  );
}

export function localeToIntl(locale: Locale): string {
  return locale;
}

/** Locale ativo para helpers puros de formatação (cliente). */
export function getActiveLocale(): Locale {
  if (typeof window === "undefined") return DEFAULT_LOCALE;
  try {
    return normalizeLocale(
      window.localStorage.getItem(LOCALE_STORAGE_KEY),
    );
  } catch {
    return DEFAULT_LOCALE;
  }
}

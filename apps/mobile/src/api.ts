import { File } from "expo-file-system";
import { Platform } from "react-native";

import {
  clearTokens,
  getAccessToken,
  getRefreshToken,
  saveTokens,
  type TokenPair,
} from "./auth";

const fallbackUrl =
  Platform.OS === "android"
    ? "http://10.0.2.2:8010"
    : "http://127.0.0.1:8010";

export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? fallbackUrl;

/** Converte URLs assinadas relativas da API em URLs absolutas. */
export function resolveApiUrl(url: string): string {
  if (url.startsWith("/")) return `${API_URL}${url}`;
  return url;
}

export type Me = {
  id: string;
  tenant_id: string;
  email: string;
  full_name: string;
  role: "OWNER" | "ADMIN" | "COLLABORATOR";
  business_profile:
    | "MEDICAL_CLINIC"
    | "AESTHETICS"
    | "PODOLOGY"
    | "SALON"
    | "BARBERSHOP"
    | "GENERAL";
  can_manage_ai_inbox: boolean;
};

export type EmploymentType = "EMPLOYEE" | "PARTNER" | "MEI";

export type Appointment = {
  id: string;
  tenant_id: string;
  collaborator_id: string;
  client_id: string;
  service_id: string;
  client_name: string;
  service_name: string;
  starts_at: string;
  ends_at: string;
  status: string;
  deposit_amount: string | null;
  subscription_id: string | null;
  checked_in_at: string | null;
};

export type Client = {
  id: string;
  full_name: string;
  phone: string;
  email: string | null;
  score: number;
  is_blocked: boolean;
};

export type Attachment = {
  id: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  created_at: string;
};

export type MedicalRecord = {
  id: string;
  client_id: string;
  title: string;
  notes: string;
  created_by: string | null;
  created_at: string;
  attachments: Attachment[];
};

export type UserSummary = {
  id: string;
  full_name: string;
  email: string;
  role: string;
  is_active: boolean;
  commission_percentage: string | null;
  commission_base: string;
  employment_type?: EmploymentType;
  can_manage_ai_inbox: boolean;
};

export type Commission = {
  user_id: string;
  commission_percentage: string | null;
  commission_base: string;
};

export type TenantSettings = {
  deposit_score_threshold: number | null;
  deposit_amount_low_score: string | null;
  theme_primary_color: string;
  agent_name: string;
};

export type ScoreEventResult = {
  id: string;
  client_id: string;
  rating: "POSITIVE" | "NEGATIVE";
  score_after: number;
};

export type Service = {
  id: string;
  name: string;
  description: string | null;
  duration_minutes: number;
  price: string;
  cost: string;
  is_active: boolean;
};

export type InventoryItem = {
  id: string;
  name: string;
  sku: string | null;
  kind: "PRODUCT" | "SUPPLY";
  unit: string;
  unit_cost: string;
  sale_price: string;
  is_active: boolean;
  low_stock: boolean;
};

export type ClientCredit = {
  id: string;
  amount: string;
  used_amount: string;
  remaining_amount: string;
  reason: string;
  reference: string;
  expires_at: string;
  is_available: boolean;
};

export type SaleItemCategory = "SERVICE" | "PACKAGE" | "PRODUCT" | "OTHER";
export type SaleStatus = "OPEN" | "PAID" | "CANCELLED";
export type SalePaymentMethod =
  | "PIX"
  | "CASH"
  | "CARD"
  | "BOLETO"
  | "TRANSFER"
  | "OTHER";

export type SaleOrderItem = {
  id: string;
  service_id: string | null;
  inventory_item_id: string | null;
  category: SaleItemCategory;
  description: string;
  quantity: number;
  unit_price: string;
  cost: string;
  total: string;
};

export type Sale = {
  id: string;
  client_id: string;
  client_name: string;
  appointment_id: string | null;
  collaborator_id: string | null;
  collaborator_name: string | null;
  status: SaleStatus;
  subtotal: string;
  discount: string;
  credit_amount: string;
  total: string;
  payment_method: SalePaymentMethod | null;
  account_id: string | null;
  financial_entry_id: string | null;
  notes: string | null;
  created_at: string;
  closed_at: string | null;
  items: SaleOrderItem[];
};

export type SaleAccount = {
  id: string;
  name: string;
  type: "CASH" | "BANK";
};

export type FinancialAccount = {
  id: string;
  name: string;
  type: "CASH" | "BANK";
  initial_balance: string;
  is_active: boolean;
};

export type FinancialAccountOption = {
  id: string;
  name: string;
  type: "CASH" | "BANK";
  is_active: boolean;
};

export type AccountBalance = {
  account_id: string;
  name: string;
  type: "CASH" | "BANK";
  initial_balance: string;
  balance: string;
};

export type FinancialEntryType = "INCOME" | "EXPENSE";
export type FinancialEntryStatus = "PENDING" | "PAID";
export type FinancialCategory =
  | "SERVICE"
  | "PACKAGE"
  | "SUBSCRIPTION"
  | "PRODUCT"
  | "OTHER_INCOME"
  | "TAX"
  | "CARD_FEE"
  | "SUPPLIES"
  | "COMMISSION"
  | "RENT"
  | "UTILITY"
  | "MARKETING"
  | "PAYROLL"
  | "PARTNER_PAYOUT"
  | "OTHER_EXPENSE";

export type FinancialEntry = {
  id: string;
  account_id: string;
  type: FinancialEntryType;
  category: FinancialCategory;
  description: string;
  amount: string;
  competence_date: string;
  cash_date: string | null;
  status: FinancialEntryStatus;
  appointment_id: string | null;
};

export type CashFlow = {
  from_date: string;
  to_date: string;
  opening_balance: string;
  inflows: string;
  outflows: string;
  closing_balance: string;
};

export type AutomationTrigger =
  | "BOOKING_CONFIRMATION"
  | "REMINDER_24H"
  | "REMINDER_2H"
  | "CHECKIN_REMINDER"
  | "POST_SERVICE"
  | "WINBACK_60D"
  | "BIRTHDAY";

export type AutomationRule = {
  id: string;
  trigger: AutomationTrigger;
  name: string;
  template: string;
  delay_minutes: number;
  is_active: boolean;
};

export type AutomationRun = {
  id: string;
  rule_id: string;
  client_id: string;
  appointment_id: string | null;
  status: "PENDING" | "SENT" | "SKIPPED" | "FAILED";
  scheduled_for: string;
  sent_at: string | null;
  error: string | null;
  created_at: string;
};

export type AutomationRunSummary = {
  processed: number;
  sent: number;
  failed: number;
  skipped: number;
};

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function toApiError(response: Response): Promise<ApiError> {
  let message = `HTTP ${response.status}`;
  try {
    const body = (await response.json()) as { detail?: unknown };
    if (typeof body.detail === "string") {
      message = body.detail;
    } else if (Array.isArray(body.detail) && body.detail.length > 0) {
      message =
        response.status === 422
          ? "Confira os dados informados."
          : `HTTP ${response.status}`;
    }
  } catch {
    // Resposta sem JSON: mantém a mensagem padrão.
  }
  return new ApiError(response.status, message);
}

const REQUEST_TIMEOUT_MS = 15000;

type ApiRequestInit = RequestInit & { timeoutMs?: number };

async function fetchWithTimeout(
  url: string,
  init: ApiRequestInit = {},
): Promise<Response> {
  const { timeoutMs = REQUEST_TIMEOUT_MS, ...fetchInit } = init;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...fetchInit, signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new ApiError(
        0,
        "A conexão com o servidor demorou demais. Verifique a rede e a URL da API.",
      );
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

async function request<T>(
  path: string,
  init: ApiRequestInit = {},
): Promise<T> {
  const response = await fetchWithTimeout(`${API_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...init.headers,
    },
  });
  if (!response.ok) throw await toApiError(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

let refreshPromise: Promise<boolean> | null = null;

async function performRefreshSession(): Promise<boolean> {
  const token = await getRefreshToken();
  if (!token) return false;
  try {
    const pair = await request<TokenPair>("/api/v1/auth/refresh", {
      method: "POST",
      body: JSON.stringify({ refresh_token: token }),
    });
    await saveTokens(pair);
    return true;
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      await clearTokens();
    }
    return false;
  }
}

function refreshSession(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = performRefreshSession().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

async function authenticatedRequest<T>(
  path: string,
  init: ApiRequestInit = {},
  retried = false,
): Promise<T> {
  const token = await getAccessToken();
  if (!token) throw new ApiError(401, "Sessão expirada");
  const headers = new Headers(init.headers);
  if (!(init.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  headers.set("Authorization", `Bearer ${token}`);
  const response = await fetchWithTimeout(`${API_URL}${path}`, {
    ...init,
    headers,
  });

  if (response.status === 401 && !retried) {
    const current = await getAccessToken();
    if (current && current !== token) {
      return authenticatedRequest<T>(path, init, true);
    }
    if (await refreshSession()) {
      return authenticatedRequest<T>(path, init, true);
    }
    if (await getRefreshToken()) {
      throw new ApiError(
        0,
        "Não foi possível renovar a sessão. Verifique a conexão.",
      );
    }
    throw new ApiError(401, "Sessão expirada");
  }
  if (!response.ok) throw await toApiError(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export async function login(input: {
  tenant_slug: string;
  email: string;
  password: string;
}): Promise<void> {
  const pair = await request<TokenPair>("/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify(input),
  });
  await saveTokens(pair);
}

export async function logout(): Promise<void> {
  const refreshToken = await getRefreshToken();
  try {
    await authenticatedRequest<void>("/api/v1/auth/logout", {
      method: "POST",
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
  } catch {
    // Logout local deve funcionar mesmo sem rede.
  } finally {
    await clearTokens();
  }
}

export async function getMe(): Promise<Me> {
  return authenticatedRequest<Me>("/api/v1/auth/me");
}

export async function getAppointments(date: string): Promise<Appointment[]> {
  const params = new URLSearchParams({ from_date: date, to_date: date });
  return authenticatedRequest<Appointment[]>(
    `/api/v1/appointments?${params.toString()}`,
  );
}

export async function checkInAppointment(id: string): Promise<Appointment> {
  return authenticatedRequest<Appointment>(`/api/v1/appointments/${id}/checkin`, {
    method: "POST",
  });
}

export type CommissionItem = {
  collaborator_id: string;
  collaborator_name: string;
  employment_type?: EmploymentType;
  completed_appointments: number;
  completed_sales: number;
  gross_revenue: string;
  commission_amount: string;
};

export type CommissionSummary = {
  from_date: string;
  to_date: string;
  items: CommissionItem[];
  total: string;
};

export async function getMyCommission(
  fromDate: string,
  toDate: string,
): Promise<CommissionSummary> {
  const params = new URLSearchParams({
    from_date: fromDate,
    to_date: toDate,
  });
  return authenticatedRequest<CommissionSummary>(
    `/api/v1/finance/my-commission?${params.toString()}`,
  );
}

export async function updateAppointmentStatus(
  id: string,
  status: "CONFIRMED" | "CANCELLED" | "COMPLETED" | "NO_SHOW",
): Promise<Appointment> {
  return authenticatedRequest<Appointment>(`/api/v1/appointments/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
}

export async function getClients(): Promise<Client[]> {
  return authenticatedRequest<Client[]>("/api/v1/clients");
}

export async function getMedicalRecords(
  clientId: string,
): Promise<MedicalRecord[]> {
  return authenticatedRequest<MedicalRecord[]>(
    `/api/v1/clients/${clientId}/records`,
  );
}

export async function createMedicalRecord(
  clientId: string,
  input: { title: string; notes: string },
): Promise<MedicalRecord> {
  return authenticatedRequest<MedicalRecord>(
    `/api/v1/clients/${clientId}/records`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export async function addLgpdConsent(clientId: string): Promise<void> {
  await authenticatedRequest<unknown>(`/api/v1/clients/${clientId}/consents`, {
    method: "POST",
    body: JSON.stringify({
      terms_version: "v1",
      purposes: ["health_data", "appointment_management"],
    }),
  });
}

export async function presignAttachment(
  clientId: string,
  recordId: string,
  input: { filename: string; content_type: string; size_bytes: number },
): Promise<{ attachment_id: string; upload_url: string; expires_in: number }> {
  const data = await authenticatedRequest<{
    attachment_id: string;
    upload_url: string;
    expires_in: number;
  }>(
    `/api/v1/clients/${clientId}/records/${recordId}/attachments/presign`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
  return { ...data, upload_url: resolveApiUrl(data.upload_url) };
}

export async function getAttachmentUrl(
  clientId: string,
  recordId: string,
  attachmentId: string,
): Promise<{ url: string; expires_in: number }> {
  const data = await authenticatedRequest<{ url: string; expires_in: number }>(
    `/api/v1/clients/${clientId}/records/${recordId}/attachments/${attachmentId}/url`,
  );
  return { ...data, url: resolveApiUrl(data.url) };
}

export async function deleteAttachment(
  clientId: string,
  recordId: string,
  attachmentId: string,
): Promise<void> {
  await authenticatedRequest<void>(
    `/api/v1/clients/${clientId}/records/${recordId}/attachments/${attachmentId}`,
    { method: "DELETE" },
  );
}

export async function addScoreEvent(
  clientId: string,
  rating: "POSITIVE" | "NEGATIVE",
): Promise<ScoreEventResult> {
  return authenticatedRequest<ScoreEventResult>(
    `/api/v1/clients/${clientId}/score-events`,
    {
      method: "POST",
      body: JSON.stringify({ rating }),
    },
  );
}

export async function getUsers(): Promise<UserSummary[]> {
  return authenticatedRequest<UserSummary[]>("/api/v1/users");
}

export async function getCommission(): Promise<Commission> {
  return authenticatedRequest<Commission>("/api/v1/users/me/commission");
}

export async function getTenantSettings(): Promise<TenantSettings> {
  return authenticatedRequest<TenantSettings>("/api/v1/tenants/settings");
}

export async function getTenantAppearance(): Promise<{
  theme_primary_color: string;
  locale: "pt-BR" | "en-US" | "es-ES";
}> {
  return authenticatedRequest<{
    theme_primary_color: string;
    locale: "pt-BR" | "en-US" | "es-ES";
  }>("/api/v1/tenants/appearance");
}

export async function getServices(): Promise<Service[]> {
  return authenticatedRequest<Service[]>("/api/v1/services");
}

export async function getInventory(): Promise<InventoryItem[]> {
  return authenticatedRequest<InventoryItem[]>("/api/v1/inventory");
}

export async function getClientCredits(clientId: string): Promise<ClientCredit[]> {
  return authenticatedRequest<ClientCredit[]>(
    `/api/v1/clients/${clientId}/credits`,
  );
}

export async function getSaleAccounts(): Promise<SaleAccount[]> {
  return authenticatedRequest<SaleAccount[]>("/api/v1/sales/accounts");
}

export async function createSaleFromAppointment(
  appointmentId: string,
): Promise<Sale> {
  return authenticatedRequest<Sale>(
    `/api/v1/sales/from-appointment/${appointmentId}`,
    { method: "POST" },
  );
}

export async function getSale(saleId: string): Promise<Sale> {
  return authenticatedRequest<Sale>(`/api/v1/sales/${saleId}`);
}

export async function listSales(
  fromDate: string,
  toDate: string,
  status?: SaleStatus,
): Promise<Sale[]> {
  const params = new URLSearchParams({
    from_date: fromDate,
    to_date: toDate,
  });
  if (status) params.set("status", status);
  return authenticatedRequest<Sale[]>(`/api/v1/sales?${params.toString()}`);
}

export async function addSaleItem(
  saleId: string,
  input: {
    service_id?: string | null;
    inventory_item_id?: string | null;
    category?: SaleItemCategory;
    description?: string | null;
    quantity?: number;
    unit_price?: string | null;
    cost?: string | null;
  },
): Promise<Sale> {
  return authenticatedRequest<Sale>(`/api/v1/sales/${saleId}/items`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function removeSaleItem(
  saleId: string,
  itemId: string,
): Promise<Sale> {
  return authenticatedRequest<Sale>(
    `/api/v1/sales/${saleId}/items/${itemId}`,
    { method: "DELETE" },
  );
}

export async function updateSale(
  saleId: string,
  changes: { discount?: string; notes?: string | null },
): Promise<Sale> {
  return authenticatedRequest<Sale>(`/api/v1/sales/${saleId}`, {
    method: "PATCH",
    body: JSON.stringify(changes),
  });
}

export async function applySaleCredit(
  saleId: string,
  input: { credit_id: string; amount: string },
): Promise<Sale> {
  return authenticatedRequest<Sale>(`/api/v1/sales/${saleId}/credits`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function closeSale(
  saleId: string,
  input: {
    payment_method: SalePaymentMethod;
    account_id: string;
    notes?: string | null;
  },
): Promise<Sale> {
  return authenticatedRequest<Sale>(`/api/v1/sales/${saleId}/close`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function cancelSale(saleId: string): Promise<Sale> {
  return authenticatedRequest<Sale>(`/api/v1/sales/${saleId}/cancel`, {
    method: "POST",
  });
}

export async function getFinancialAccounts(): Promise<FinancialAccount[]> {
  return authenticatedRequest<FinancialAccount[]>("/api/v1/finance/accounts");
}

export async function getFinancialAccountOptions(): Promise<
  FinancialAccountOption[]
> {
  return authenticatedRequest<FinancialAccountOption[]>(
    "/api/v1/finance/accounts/options",
  );
}

export async function getAccountBalances(): Promise<AccountBalance[]> {
  return authenticatedRequest<AccountBalance[]>(
    "/api/v1/finance/accounts/balances",
  );
}

export async function getFinancialEntries(
  fromDate: string,
  toDate: string,
): Promise<FinancialEntry[]> {
  const params = new URLSearchParams({
    from_date: fromDate,
    to_date: toDate,
  });
  return authenticatedRequest<FinancialEntry[]>(
    `/api/v1/finance/entries?${params.toString()}`,
  );
}

export async function createFinancialEntry(input: {
  account_id: string;
  type: FinancialEntryType;
  category: FinancialCategory;
  description: string;
  amount: string;
  competence_date: string;
  cash_date: string | null;
  status: FinancialEntryStatus;
}): Promise<FinancialEntry> {
  return authenticatedRequest<FinancialEntry>("/api/v1/finance/entries", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function getCashFlow(
  fromDate: string,
  toDate: string,
): Promise<CashFlow> {
  const params = new URLSearchParams({
    from_date: fromDate,
    to_date: toDate,
  });
  return authenticatedRequest<CashFlow>(
    `/api/v1/finance/cash-flow?${params.toString()}`,
  );
}

export async function getCommissions(
  fromDate: string,
  toDate: string,
): Promise<CommissionSummary> {
  const params = new URLSearchParams({
    from_date: fromDate,
    to_date: toDate,
  });
  return authenticatedRequest<CommissionSummary>(
    `/api/v1/finance/commissions?${params.toString()}`,
  );
}

export async function getAutomationRules(): Promise<AutomationRule[]> {
  return authenticatedRequest<AutomationRule[]>("/api/v1/automations/rules");
}

export async function updateAutomationRule(
  ruleId: string,
  changes: { name?: string; template?: string; is_active?: boolean },
): Promise<AutomationRule> {
  return authenticatedRequest<AutomationRule>(
    `/api/v1/automations/rules/${ruleId}`,
    { method: "PATCH", body: JSON.stringify(changes) },
  );
}

export async function getAutomationRuns(): Promise<AutomationRun[]> {
  return authenticatedRequest<AutomationRun[]>("/api/v1/automations/runs");
}

export async function runAutomations(): Promise<AutomationRunSummary> {
  return authenticatedRequest<AutomationRunSummary>("/api/v1/automations/run", {
    method: "POST",
  });
}

export type AiConversationStatus = "OPEN" | "HUMAN" | "CLOSED";

export type AiConversation = {
  id: string;
  client_id: string | null;
  client_name: string | null;
  phone: string;
  status: AiConversationStatus;
  needs_approval: boolean;
  approval_note: string | null;
  last_message: string | null;
  last_message_at: string;
  last_intent: string | null;
};

export type AiMessage = {
  id: string;
  direction: "INBOUND" | "OUTBOUND";
  content: string;
  intent: string | null;
  created_at: string;
};

export type AiConversationDetail = AiConversation & {
  messages: AiMessage[];
};

export type AiSummary = {
  date: string;
  agent_name: string;
  open_conversations: number;
  human_conversations: number;
  approvals_pending: number;
  messages_today: number;
  appointments_today: number;
  birthdays: {
    client_id: string;
    full_name: string;
    birth_date: string;
    days_until: number;
  }[];
};

export async function getAiSummary(day?: string): Promise<AiSummary> {
  const query = day ? `?date=${encodeURIComponent(day)}` : "";
  return authenticatedRequest<AiSummary>(`/api/v1/ai/summary${query}`);
}

export type AiCheckin = {
  appointment_id: string;
  client_name: string;
  service_name: string;
  collaborator_name: string;
  starts_at: string;
  checked_in_at: string;
};

export async function getAiCheckins(day?: string): Promise<AiCheckin[]> {
  const query = day ? `?date=${encodeURIComponent(day)}` : "";
  return authenticatedRequest<AiCheckin[]>(
    `/api/v1/ai/inbox/checkins${query}`,
  );
}

export async function getAiConversations(): Promise<AiConversation[]> {
  return authenticatedRequest<AiConversation[]>("/api/v1/ai/conversations");
}

export async function getAiConversation(
  id: string,
): Promise<AiConversationDetail> {
  return authenticatedRequest<AiConversationDetail>(
    `/api/v1/ai/conversations/${id}`,
  );
}

export async function takeoverAiConversation(
  id: string,
): Promise<AiConversationDetail> {
  return authenticatedRequest<AiConversationDetail>(
    `/api/v1/ai/conversations/${id}/takeover`,
    { method: "POST" },
  );
}

export async function approveAiConversation(
  id: string,
): Promise<AiConversationDetail> {
  return authenticatedRequest<AiConversationDetail>(
    `/api/v1/ai/conversations/${id}/approve`,
    { method: "POST" },
  );
}

export async function sendAiConversationMessage(
  id: string,
  content: string,
): Promise<AiMessage> {
  return authenticatedRequest<AiMessage>(
    `/api/v1/ai/conversations/${id}/messages`,
    {
      method: "POST",
      body: JSON.stringify({ content }),
    },
  );
}

export async function closeAiConversation(
  id: string,
): Promise<AiConversationDetail> {
  return authenticatedRequest<AiConversationDetail>(
    `/api/v1/ai/conversations/${id}/close`,
    { method: "POST" },
  );
}

export type AiDraft = {
  id: string;
  kind: "schedule" | "reschedule" | "cancel" | "expense";
  summary: string;
};

export type AiCommandResult = {
  conversation_id: string;
  reply: string;
  drafts: AiDraft[];
};

export type AiCommandConfirmation = {
  message: string;
  kind?: "appointment" | "expense" | string;
  appointment_id: string;
  status: string;
  starts_at: string;
  service_name: string;
  client_name: string;
  collaborator_name: string;
  expense_id?: string | null;
  expense_amount?: string | number | null;
  expense_category?: string | null;
  expense_description?: string | null;
  expense_competence_date?: string | null;
  expense_cash_date?: string | null;
  expense_status?: string | null;
};

export async function sendAiCommand(
  text: string,
  conversationId?: string | null,
): Promise<AiCommandResult> {
  return authenticatedRequest<AiCommandResult>("/api/v1/ai/command", {
    method: "POST",
    body: JSON.stringify({
      text,
      conversation_id: conversationId ?? null,
    }),
    timeoutMs: 60000,
  });
}

export async function confirmAiDraft(
  draftId: string,
): Promise<AiCommandConfirmation> {
  return authenticatedRequest<AiCommandConfirmation>(
    "/api/v1/ai/command/confirm",
    {
      method: "POST",
      body: JSON.stringify({ draft_id: draftId }),
      timeoutMs: 30000,
    },
  );
}

export async function transcribeAiAudio(
  uri: string,
): Promise<{ text: string }> {
  const extension = uri.split(".").pop()?.toLowerCase() ?? "m4a";
  const fallbackType =
    extension === "wav"
      ? "audio/wav"
      : extension === "mp3"
        ? "audio/mpeg"
        : extension === "webm"
          ? "audio/webm"
          : "audio/m4a";
  const recorded = new File(uri);
  // O fetch do Expo (winter fetch) aceita objetos com bytes()/name/type;
  // o Blob do React Native não suporta ser criado a partir de Uint8Array.
  const filePart = {
    name: `comando.${extension}`,
    type: recorded.type || fallbackType,
    bytes: () => recorded.bytes(),
  };
  const form = new FormData();
  form.append("file", filePart as unknown as Blob);
  return authenticatedRequest<{ text: string }>(
    "/api/v1/ai/command/transcribe",
    { method: "POST", body: form, timeoutMs: 60000 },
  );
}

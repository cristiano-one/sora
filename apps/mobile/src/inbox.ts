import type { AiConversation, Me } from "./api";
import { getActiveLocale, translate, type Locale } from "./i18n";
import { lightColors, type ThemeColors } from "./theme";

export function canAccessInbox(me: Me): boolean {
  return (
    me.role === "OWNER" ||
    me.role === "ADMIN" ||
    me.can_manage_ai_inbox
  );
}

export function formatPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 11) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return phone;
}

export function maskPhone(phone: string): string {
  if (phone.includes("*")) return phone;
  const digits = phone.replace(/\D/g, "");
  if (digits.length >= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 3)}****-${digits.slice(-4)}`;
  }
  return "(**) ****-****";
}

export function formatPhoneForRole(phone: string, role?: string): string {
  // Defesa em profundidade: somente OWNER/ADMIN recebem telefone completo.
  if (role === "OWNER" || role === "ADMIN") return formatPhone(phone);
  return maskPhone(phone);
}

export function conversationTitle(
  conversation: AiConversation,
  role?: string,
): string {
  return (
    conversation.client_name?.trim() ||
    formatPhoneForRole(conversation.phone, role)
  );
}

export function conversationPreview(
  conversation: AiConversation,
  locale: Locale = getActiveLocale(),
): string {
  return (
    conversation.last_message?.trim() ||
    translate(locale, "inbox.previewEmpty", "Sem mensagens ainda.")
  );
}

export function conversationStatusLabel(
  conversation: AiConversation,
  locale: Locale = getActiveLocale(),
): string {
  if (conversation.needs_approval) {
    return translate(locale, "inbox.status.approval", "Aprovação");
  }
  if (conversation.status === "HUMAN") {
    return translate(locale, "inbox.status.human", "Humano");
  }
  if (conversation.status === "CLOSED") {
    return translate(locale, "inbox.status.closed", "Encerrada");
  }
  return translate(locale, "brand.name", "SORA IA");
}

export function conversationStatusTone(
  conversation: AiConversation,
  palette: ThemeColors = lightColors,
): {
  background: string;
  color: string;
} {
  if (conversation.needs_approval) {
    return { background: palette.warningSoft, color: palette.warning };
  }
  if (conversation.status === "HUMAN") {
    return { background: palette.primarySoft, color: palette.primaryText };
  }
  if (conversation.status === "CLOSED") {
    return { background: palette.neutralSoft, color: palette.muted };
  }
  return { background: palette.successSoft, color: palette.success };
}

function inboxPriority(conversation: AiConversation): number {
  if (conversation.needs_approval) return 0;
  if (conversation.status === "HUMAN") return 1;
  if (conversation.status === "OPEN") return 2;
  return 3;
}

export function sortConversations(
  conversations: AiConversation[],
): AiConversation[] {
  return [...conversations].sort((left, right) => {
    const priority = inboxPriority(left) - inboxPriority(right);
    if (priority !== 0) return priority;
    return (
      new Date(right.last_message_at).getTime() -
      new Date(left.last_message_at).getTime()
    );
  });
}

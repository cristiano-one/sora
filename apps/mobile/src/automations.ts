import type { AutomationRun, AutomationTrigger } from "./api";
import {
  getActiveLocale,
  interpolate,
  translate,
  type Locale,
} from "./i18n";
import { lightColors, type ThemeColors } from "./theme";

const TRIGGER_LABEL: Record<AutomationTrigger, string> = {
  BOOKING_CONFIRMATION: "Confirmação de agendamento",
  REMINDER_24H: "Lembrete 24h antes",
  REMINDER_2H: "Lembrete 2h antes",
  CHECKIN_REMINDER: "Lembrete de check-in",
  POST_SERVICE: "Pós-atendimento",
  WINBACK_60D: "Recuperação (60 dias)",
  BIRTHDAY: "Aniversário",
};

const RUN_STATUS_LABEL: Record<AutomationRun["status"], string> = {
  PENDING: "Pendente",
  SENT: "Enviada",
  SKIPPED: "Ignorada",
  FAILED: "Falhou",
};

export function automationTriggerLabel(
  trigger: AutomationTrigger,
  locale: Locale = getActiveLocale(),
): string {
  return translate(
    locale,
    `automations.trigger.${trigger}`,
    TRIGGER_LABEL[trigger] ?? trigger,
  );
}

export function automationRunStatusLabel(
  status: AutomationRun["status"],
  locale: Locale = getActiveLocale(),
): string {
  return translate(
    locale,
    `automations.runStatus.${status}`,
    RUN_STATUS_LABEL[status] ?? status,
  );
}

export function automationRunStatusTone(
  status: AutomationRun["status"],
  palette: ThemeColors = lightColors,
): { background: string; color: string } {
  if (status === "SENT") {
    return { background: palette.successSoft, color: palette.success };
  }
  if (status === "FAILED") {
    return { background: palette.dangerSoft, color: palette.danger };
  }
  if (status === "SKIPPED") {
    return { background: palette.neutralSoft, color: palette.muted };
  }
  return { background: palette.warningSoft, color: palette.warning };
}

function decimalLabel(value: number, locale: Locale): string {
  const fixed = value.toFixed(1);
  return locale === "en-US" ? fixed : fixed.replace(".", ",");
}

export function formatDelayMinutes(
  minutes: number,
  locale: Locale = getActiveLocale(),
): string {
  if (minutes <= 0) {
    return translate(locale, "automations.delay.immediate", "Imediato");
  }
  if (minutes < 60) {
    return interpolate(
      translate(locale, "automations.delay.minutes", "{count} min"),
      { count: minutes },
    );
  }
  if (minutes < 1440) {
    const hours = minutes / 60;
    const value = Number.isInteger(hours) ? hours : decimalLabel(hours, locale);
    return interpolate(
      translate(locale, "automations.delay.hours", "{value} h"),
      { value },
    );
  }
  const days = minutes / 1440;
  const value = Number.isInteger(days) ? days : decimalLabel(days, locale);
  const key =
    Number.isInteger(days) && days === 1
      ? "automations.delay.daySingular"
      : "automations.delay.dayPlural";
  return interpolate(
    translate(
      locale,
      key,
      key === "automations.delay.daySingular"
        ? "{count} dia"
        : "{count} dias",
    ),
    { count: value },
  );
}

export function automationRunSummaryLabel(
  summary: {
    processed: number;
    sent: number;
    failed: number;
    skipped: number;
  },
  locale: Locale = getActiveLocale(),
): string {
  return interpolate(
    translate(
      locale,
      "automations.summary",
      "{processed} processada(s) · {sent} enviada(s) · {failed} falha(s) · {skipped} ignorada(s)",
    ),
    {
      processed: summary.processed,
      sent: summary.sent,
      failed: summary.failed,
      skipped: summary.skipped,
    },
  );
}

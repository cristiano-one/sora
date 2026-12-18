import type { SalePaymentMethod, SaleStatus } from "./api";
import { getActiveLocale, translate, type Locale } from "./i18n";
import { lightColors, type ThemeColors } from "./theme";

export const SALE_PAYMENT_METHODS: SalePaymentMethod[] = [
  "PIX",
  "CASH",
  "CARD",
  "BOLETO",
  "TRANSFER",
  "OTHER",
];

const SALE_STATUS_LABEL: Record<SaleStatus, string> = {
  OPEN: "Aberta",
  PAID: "Paga",
  CANCELLED: "Cancelada",
};

const PAYMENT_METHOD_LABEL: Record<SalePaymentMethod, string> = {
  PIX: "Pix",
  CASH: "Dinheiro",
  CARD: "Cartão",
  BOLETO: "Boleto",
  TRANSFER: "Transferência",
  OTHER: "Outro",
};

export function saleStatusLabel(
  status: SaleStatus,
  locale: Locale = getActiveLocale(),
): string {
  return translate(
    locale,
    `sales.status.${status}`,
    SALE_STATUS_LABEL[status] ?? status,
  );
}

export function paymentMethodLabel(
  method: SalePaymentMethod,
  locale: Locale = getActiveLocale(),
): string {
  return translate(
    locale,
    `sales.payment.${method}`,
    PAYMENT_METHOD_LABEL[method] ?? method,
  );
}

export function saleStatusTone(
  status: SaleStatus,
  palette: ThemeColors = lightColors,
): { background: string; color: string } {
  if (status === "PAID") {
    return { background: palette.successSoft, color: palette.success };
  }
  if (status === "CANCELLED") {
    return { background: palette.neutralSoft, color: palette.muted };
  }
  return { background: palette.primarySoft, color: palette.primaryText };
}

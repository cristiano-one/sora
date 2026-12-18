import type {
  FinancialCategory,
  FinancialEntryStatus,
  FinancialEntryType,
} from "./api";
import { getActiveLocale, translate, type Locale } from "./i18n";

export const INCOME_CATEGORIES: FinancialCategory[] = [
  "SERVICE",
  "PACKAGE",
  "SUBSCRIPTION",
  "PRODUCT",
  "OTHER_INCOME",
];

export const EXPENSE_CATEGORIES: FinancialCategory[] = [
  "TAX",
  "CARD_FEE",
  "SUPPLIES",
  "COMMISSION",
  "RENT",
  "UTILITY",
  "MARKETING",
  "PAYROLL",
  "PARTNER_PAYOUT",
  "OTHER_EXPENSE",
];

const CATEGORY_LABEL: Record<FinancialCategory, string> = {
  SERVICE: "Serviços",
  PACKAGE: "Pacotes",
  SUBSCRIPTION: "Assinaturas",
  PRODUCT: "Produtos",
  OTHER_INCOME: "Outras entradas",
  TAX: "Impostos",
  CARD_FEE: "Taxa de cartão",
  SUPPLIES: "Insumos",
  COMMISSION: "Comissões",
  RENT: "Aluguel",
  UTILITY: "Contas",
  MARKETING: "Marketing",
  PAYROLL: "Folha",
  PARTNER_PAYOUT: "Repasses de parceiros",
  OTHER_EXPENSE: "Outras despesas",
};

const ENTRY_STATUS_LABEL: Record<FinancialEntryStatus, string> = {
  PENDING: "Pendente",
  PAID: "Pago",
};

export function categoriesForType(
  type: FinancialEntryType,
): FinancialCategory[] {
  return type === "INCOME" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
}

export function financeCategoryLabel(
  category: FinancialCategory,
  locale: Locale = getActiveLocale(),
): string {
  return translate(
    locale,
    `finance.category.${category}`,
    CATEGORY_LABEL[category] ?? category,
  );
}

export function financeEntryStatusLabel(
  status: FinancialEntryStatus,
  locale: Locale = getActiveLocale(),
): string {
  return translate(
    locale,
    `finance.entryStatus.${status}`,
    ENTRY_STATUS_LABEL[status] ?? status,
  );
}

export function financeEntryTypeLabel(
  type: FinancialEntryType,
  locale: Locale = getActiveLocale(),
): string {
  return translate(
    locale,
    `finance.entryType.${type}`,
    type === "INCOME" ? "Entrada" : "Saída",
  );
}

export function accountTypeLabel(
  type: "CASH" | "BANK",
  locale: Locale = getActiveLocale(),
): string {
  return translate(
    locale,
    `finance.accountType.${type}`,
    type === "CASH" ? "Caixa" : "Banco",
  );
}

export function sumMoney(values: string[]): string {
  let cents = 0n;
  for (const value of values) {
    const trimmed = value.trim();
    const negative = trimmed.startsWith("-");
    const normalized = trimmed.replace(/[^0-9.]/g, "");
    const [whole = "0", fraction = ""] = normalized.split(".");
    const amount =
      BigInt(whole || "0") * 100n +
      BigInt(`${fraction}00`.slice(0, 2));
    cents += negative ? -amount : amount;
  }
  const sign = cents < 0n ? "-" : "";
  const absolute = cents < 0n ? -cents : cents;
  const fraction = (absolute % 100n).toString().padStart(2, "0");
  return `${sign}${absolute / 100n}.${fraction}`;
}

export function shiftMonth(anchor: string, delta: number): string {
  const [year, month] = anchor.split("-").map(Number);
  if (!year || !month) return anchor;
  const shifted = new Date(Date.UTC(year, month - 1 + delta, 1));
  return `${shifted.getUTCFullYear()}-${String(
    shifted.getUTCMonth() + 1,
  ).padStart(2, "0")}-01`;
}

export function monthRange(anchor: string): {
  fromDate: string;
  toDate: string;
} {
  const [year, month] = anchor.split("-").map(Number);
  if (!year || !month) {
    return { fromDate: anchor, toDate: anchor };
  }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const prefix = `${year}-${String(month).padStart(2, "0")}`;
  return {
    fromDate: `${prefix}-01`,
    toDate: `${prefix}-${String(lastDay).padStart(2, "0")}`,
  };
}

export function monthLabel(
  anchor: string,
  locale: Locale = getActiveLocale(),
): string {
  const [year, month] = anchor.split("-").map(Number);
  if (!year || !month) return anchor;
  const label = new Intl.DateTimeFormat(locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, 1)));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

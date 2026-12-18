import { describe, expect, it } from "vitest";

import {
  accountTypeLabel,
  categoriesForType,
  EXPENSE_CATEGORIES,
  financeCategoryLabel,
  financeEntryStatusLabel,
  financeEntryTypeLabel,
  monthLabel,
  monthRange,
  shiftMonth,
  sumMoney,
} from "../src/finance";

describe("finance helpers", () => {
  it("soma valores monetários em string usando centavos inteiros", () => {
    expect(sumMoney(["10.50", "2.25"])).toBe("12.75");
    expect(sumMoney(["10.00", "-2.50"])).toBe("7.50");
    expect(sumMoney([])).toBe("0.00");
    expect(sumMoney(["0.10", "0.20"])).toBe("0.30");
  });

  it("calcula período mensal e navegação de competência", () => {
    expect(monthRange("2026-02-15")).toEqual({
      fromDate: "2026-02-01",
      toDate: "2026-02-28",
    });
    expect(monthRange("2024-02-10")).toEqual({
      fromDate: "2024-02-01",
      toDate: "2024-02-29",
    });
    expect(shiftMonth("2026-01-15", -1)).toBe("2025-12-01");
    expect(shiftMonth("2026-12-31", 1)).toBe("2027-01-01");
    expect(monthLabel("2026-03-10").toLowerCase()).toContain("março");
    expect(monthLabel("2026-03-10", "en-US").toLowerCase()).toContain("march");
    expect(monthLabel("2026-03-10", "es-ES").toLowerCase()).toContain("marzo");
  });

  it("mapeia categorias e rótulos financeiros", () => {
    expect(categoriesForType("INCOME")).toContain("SERVICE");
    expect(categoriesForType("INCOME")).not.toContain("RENT");
    expect(categoriesForType("EXPENSE")).toContain("RENT");
    expect(categoriesForType("EXPENSE")).toContain("PARTNER_PAYOUT");
    expect(categoriesForType("EXPENSE")).not.toContain("SERVICE");
    expect(categoriesForType("INCOME")).not.toContain("PARTNER_PAYOUT");
    expect(EXPENSE_CATEGORIES).toContain("PARTNER_PAYOUT");
    expect(financeCategoryLabel("CARD_FEE")).toBe("Taxa de cartão");
    expect(financeCategoryLabel("PARTNER_PAYOUT")).toBe(
      "Repasses de parceiros",
    );
    expect(financeCategoryLabel("PARTNER_PAYOUT", "en-US")).toBe(
      "Partner payouts",
    );
    expect(financeCategoryLabel("PARTNER_PAYOUT", "es-ES")).toBe(
      "Pagos a socios",
    );
    expect(financeEntryStatusLabel("PAID")).toBe("Pago");
    expect(financeEntryTypeLabel("INCOME")).toBe("Entrada");
    expect(accountTypeLabel("CASH")).toBe("Caixa");
    expect(accountTypeLabel("BANK")).toBe("Banco");
  });
});

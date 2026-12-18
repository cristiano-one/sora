import { describe, expect, it } from "vitest";

import { normalizeDecimal, normalizeMoneyInput } from "../src/money";

describe("money helpers", () => {
  it("normaliza decimais com vírgula ou ponto sem float", () => {
    expect(normalizeDecimal("R$ 1.234,50")).toBe("1234.50");
    expect(normalizeDecimal("10,5")).toBe("10.5");
    expect(normalizeDecimal("abc")).toBe("0");
  });

  it("valida e formata entradas monetárias positivas", () => {
    expect(normalizeMoneyInput("10")).toBe("10.00");
    expect(normalizeMoneyInput("10,5")).toBe("10.50");
    expect(normalizeMoneyInput("R$ 1.234,50")).toBe("1234.50");
    expect(normalizeMoneyInput(",50")).toBe("0.50");
    expect(normalizeMoneyInput("0")).toBeNull();
    expect(normalizeMoneyInput("0", { allowZero: true })).toBe("0.00");
    expect(normalizeMoneyInput("-5")).toBeNull();
    expect(normalizeMoneyInput("10,505")).toBeNull();
    expect(normalizeMoneyInput("abc")).toBeNull();
  });
});

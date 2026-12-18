import { describe, expect, it } from "vitest";

import {
  paymentMethodLabel,
  SALE_PAYMENT_METHODS,
  saleStatusLabel,
  saleStatusTone,
} from "../src/sales";
import { darkColors } from "../src/theme";

describe("sales helpers", () => {
  it("rotula status e formas de pagamento", () => {
    expect(saleStatusLabel("OPEN")).toBe("Aberta");
    expect(saleStatusLabel("PAID")).toBe("Paga");
    expect(saleStatusLabel("CANCELLED")).toBe("Cancelada");
    expect(paymentMethodLabel("PIX")).toBe("Pix");
    expect(paymentMethodLabel("CASH")).toBe("Dinheiro");
    expect(SALE_PAYMENT_METHODS).toContain("CARD");
  });

  it("aceita locale opcional mantendo pt-BR como padrão", () => {
    expect(saleStatusLabel("OPEN", "en-US")).toBe("Open");
    expect(saleStatusLabel("PAID", "es-ES")).toBe("Pagada");
    expect(paymentMethodLabel("CASH", "en-US")).toBe("Cash");
  });

  it("aplica tons de status conforme a paleta", () => {
    expect(saleStatusTone("PAID", darkColors)).toEqual({
      background: darkColors.successSoft,
      color: darkColors.success,
    });
    expect(saleStatusTone("OPEN", darkColors)).toEqual({
      background: darkColors.primarySoft,
      color: darkColors.primaryText,
    });
    expect(saleStatusTone("CANCELLED", darkColors)).toEqual({
      background: darkColors.neutralSoft,
      color: darkColors.muted,
    });
  });
});

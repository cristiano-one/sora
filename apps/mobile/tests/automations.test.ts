import { describe, expect, it } from "vitest";

import {
  automationRunStatusLabel,
  automationRunStatusTone,
  automationRunSummaryLabel,
  automationTriggerLabel,
  formatDelayMinutes,
} from "../src/automations";
import { darkColors } from "../src/theme";

describe("automation helpers", () => {
  it("rotula gatilhos, execuções e resumo", () => {
    expect(automationTriggerLabel("WINBACK_60D")).toBe("Recuperação (60 dias)");
    expect(automationTriggerLabel("CHECKIN_REMINDER")).toBe(
      "Lembrete de check-in",
    );
    expect(automationRunStatusLabel("SENT")).toBe("Enviada");
    expect(automationRunStatusLabel("FAILED")).toBe("Falhou");
    expect(
      automationRunSummaryLabel({
        processed: 4,
        sent: 3,
        failed: 1,
        skipped: 0,
      }),
    ).toBe("4 processada(s) · 3 enviada(s) · 1 falha(s) · 0 ignorada(s)");
  });

  it("formata atraso e tons de status", () => {
    expect(formatDelayMinutes(0)).toBe("Imediato");
    expect(formatDelayMinutes(45)).toBe("45 min");
    expect(formatDelayMinutes(120)).toBe("2 h");
    expect(formatDelayMinutes(90)).toBe("1,5 h");
    expect(formatDelayMinutes(1440)).toBe("1 dia");
    expect(formatDelayMinutes(2880)).toBe("2 dias");
    expect(automationTriggerLabel("BIRTHDAY", "en-US")).toBe("Birthday");
    expect(automationRunStatusLabel("FAILED", "es-ES")).toBe("Falló");
    expect(formatDelayMinutes(90, "en-US")).toBe("1.5 h");
    expect(formatDelayMinutes(1440, "en-US")).toBe("1 day");
    expect(
      automationRunSummaryLabel(
        { processed: 1, sent: 1, failed: 0, skipped: 0 },
        "en-US",
      ),
    ).toBe("1 processed · 1 sent · 0 failed · 0 skipped");
    expect(automationRunStatusTone("SENT", darkColors)).toEqual({
      background: darkColors.successSoft,
      color: darkColors.success,
    });
    expect(automationRunStatusTone("FAILED", darkColors)).toEqual({
      background: darkColors.dangerSoft,
      color: darkColors.danger,
    });
  });
});

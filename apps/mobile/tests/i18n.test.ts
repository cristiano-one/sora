import { describe, expect, it } from "vitest";

import {
  DEFAULT_LOCALE,
  DICTIONARIES,
  getActiveLocale,
  interpolate,
  isLocale,
  normalizeLocale,
  setActiveLocale,
  translate,
  translateBiometricLabel,
  translateBiometricMessage,
} from "../src/i18n";

describe("i18n mobile", () => {
  it("mantém pt-BR como padrão e normaliza locales", () => {
    expect(DEFAULT_LOCALE).toBe("pt-BR");
    expect(isLocale("pt-BR")).toBe(true);
    expect(normalizeLocale(null)).toBe("pt-BR");
    expect(normalizeLocale("en")).toBe("en-US");
    expect(normalizeLocale("es-MX")).toBe("es-ES");
    expect(normalizeLocale("xx")).toBe("pt-BR");
  });

  it("traduz chaves com fallback pt-BR", () => {
    expect(translate("pt-BR", "login.submit")).toBe("Entrar");
    expect(translate("en-US", "login.submit")).toBe("Sign in");
    expect(translate("es-ES", "tab.home")).toBe("Inicio");
    expect(translate("en-US", "missing.key", "fallback")).toBe("fallback");
  });

  it("mantém todas as chaves pt-BR em inglês e espanhol", () => {
    const baseKeys = Object.keys(DICTIONARIES["pt-BR"]);
    for (const locale of ["en-US", "es-ES"] as const) {
      expect(
        baseKeys.filter((key) => !DICTIONARIES[locale][key]?.trim()),
      ).toEqual([]);
    }
  });

  it("sincroniza o locale ativo padrão pt-BR e interpola placeholders", () => {
    try {
      expect(getActiveLocale()).toBe("pt-BR");
      expect(interpolate("Olá, {name} · {count}", { name: "Ana", count: 2 })).toBe(
        "Olá, Ana · 2",
      );
      setActiveLocale("en-US");
      expect(getActiveLocale()).toBe("en-US");
      setActiveLocale("pt-BR");
    } finally {
      setActiveLocale("pt-BR");
    }
  });

  it("traduz vínculos da equipe e indicadores financeiros", () => {
    for (const locale of ["pt-BR", "en-US", "es-ES"] as const) {
      for (const key of [
        "finance.category.PARTNER_PAYOUT",
        "finance.commissionPayout",
        "finance.commissionPayroll",
        "finance.subtitleAdmin",
        "team.employment.EMPLOYEE",
        "team.employment.PARTNER",
        "team.employment.MEI",
      ]) {
        expect(DICTIONARIES[locale][key]?.trim()).toBeTruthy();
      }
    }
    expect(translate("en-US", "team.employment.PARTNER")).toBe("Partner");
    expect(translate("es-ES", "finance.commissionPayout")).toBe("Pago");
  });

  it("traduz rótulos e mensagens de biometria", () => {
    expect(translateBiometricLabel("Impressão digital", "en-US")).toBe(
      "Fingerprint",
    );
    expect(translateBiometricLabel("Face ID", "es-ES")).toBe("Face ID");
    expect(
      translateBiometricMessage("Desbloqueio por biometria cancelado.", "en-US"),
    ).toBe("Biometric unlock cancelled.");
    expect(translateBiometricMessage("outra mensagem", "en-US")).toBe(
      "outra mensagem",
    );
  });
});

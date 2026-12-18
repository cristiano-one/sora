import { beforeEach, describe, expect, it } from "vitest";

import {
  DEFAULT_LOCALE,
  DICTIONARIES,
  isLocale,
  LOCALE_STORAGE_KEY,
  normalizeLocale,
  readStoredLocale,
  translate,
  writeStoredLocale,
} from "../lib/i18n";

const storage = new Map<string, string>();

Object.defineProperty(window, "localStorage", {
  configurable: true,
  value: {
    clear: () => storage.clear(),
    getItem: (key: string) => storage.get(key) ?? null,
    removeItem: (key: string) => {
      storage.delete(key);
    },
    setItem: (key: string, value: string) => {
      storage.set(key, value);
    },
  },
});

describe("i18n", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("mantém pt-BR como padrão e normaliza variações", () => {
    expect(DEFAULT_LOCALE).toBe("pt-BR");
    expect(isLocale("pt-BR")).toBe(true);
    expect(isLocale("en-US")).toBe(true);
    expect(isLocale("es-ES")).toBe(true);
    expect(isLocale("fr-FR")).toBe(false);
    expect(normalizeLocale(null)).toBe("pt-BR");
    expect(normalizeLocale("en")).toBe("en-US");
    expect(normalizeLocale("es-MX")).toBe("es-ES");
    expect(normalizeLocale("xx")).toBe("pt-BR");
  });

  it("traduz chaves, interpola e faz fallback para pt-BR", () => {
    expect(translate("pt-BR", "login.submit")).toBe("Entrar");
    expect(translate("en-US", "login.submit")).toBe("Sign in");
    expect(translate("es-ES", "login.submit")).toBe("Entrar");
    expect(
      translate("en-US", "public.quotaRemaining", {
        remaining: 2,
        total: 4,
      }),
    ).toBe("2 of 4 remaining");
    expect(translate("en-US", "chave.inexistente", undefined, "fallback")).toBe(
      "fallback",
    );
  });

  it("tem todas as chaves pt-BR traduzidas em inglês e espanhol", () => {
    const baseKeys = Object.keys(DICTIONARIES["pt-BR"]);
    for (const locale of ["en-US", "es-ES"] as const) {
      const missing = baseKeys.filter(
        (key) => !DICTIONARIES[locale][key]?.trim(),
      );
      expect(missing).toEqual([]);
    }
  });

  it("persiste e restaura o locale escolhido", () => {
    expect(readStoredLocale()).toBe("pt-BR");
    writeStoredLocale("es-ES");
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("es-ES");
    expect(readStoredLocale()).toBe("es-ES");
  });
});

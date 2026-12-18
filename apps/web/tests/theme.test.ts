import { beforeEach, describe, expect, it } from "vitest";

import {
  applyThemeToDocument,
  buildThemeVariables,
  contrastRatio,
  isThemeMode,
  normalizeHexColor,
  readStoredThemeMode,
  relativeLuminance,
  resolveTheme,
  THEME_MODE_STORAGE_KEY,
  writeStoredThemeMode,
} from "../lib/theme";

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

describe("tema web", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
  });

  it("aceita somente os modos suportados", () => {
    expect(isThemeMode("system")).toBe(true);
    expect(isThemeMode("light")).toBe(true);
    expect(isThemeMode("dark")).toBe(true);
    expect(isThemeMode("auto")).toBe(false);
    expect(isThemeMode(null)).toBe(false);
  });

  it("segue o sistema no modo automático e permite forçar claro/escuro", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("light", true)).toBe("light");
  });

  it("salva e restaura a preferência no navegador", () => {
    expect(readStoredThemeMode()).toBe("system");
    writeStoredThemeMode("dark");
    expect(window.localStorage.getItem(THEME_MODE_STORAGE_KEY)).toBe("dark");
    expect(readStoredThemeMode()).toBe("dark");
  });

  it("trata valor inválido no armazenamento como automático", () => {
    window.localStorage.setItem(THEME_MODE_STORAGE_KEY, "invalido");
    expect(readStoredThemeMode()).toBe("system");
  });

  it("aplica o tema no elemento raiz do documento", () => {
    applyThemeToDocument("dark", document.documentElement);
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");

    applyThemeToDocument("light", document.documentElement);
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.style.colorScheme).toBe("light");
  });

  it("normaliza cores hexadecimais válidas e usa fallback em inválidas", () => {
    expect(normalizeHexColor("#ABC")).toBe("#aabbcc");
    expect(normalizeHexColor("4F46E5")).toBe("#4f46e5");
    expect(normalizeHexColor("cor-invalida")).toBe("#4f46e5");
  });

  it("deriva as variáveis do tema no claro com contraste", () => {
    const vars = buildThemeVariables("#4f46e5", "light");
    expect(vars["--primary"]).toBe("#4f46e5");
    expect(vars["--primary-text"]).not.toBe("");
    expect(contrastRatio(vars["--primary-text"], "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(vars["--on-primary"], vars["--primary"])).toBeGreaterThanOrEqual(4.5);
    expect(vars["--primary-soft"]).not.toBe(vars["--primary"]);
    expect(vars["--primary-border"]).not.toBe(vars["--primary"]);
    expect(vars["--primary-soft-border"]).not.toBe(vars["--primary"]);
  });

  it("reflete a cor do tenant também no modo escuro com derivadas próprias", () => {
    const rose = buildThemeVariables("#e11d48", "dark");
    const indigo = buildThemeVariables("#4f46e5", "dark");
    expect(rose["--primary"]).toBe("#e11d48");
    expect(rose["--primary-soft"]).not.toBe(indigo["--primary-soft"]);
    expect(relativeLuminance(rose["--primary-soft"])).toBeLessThan(0.2);
    expect(
      contrastRatio(rose["--primary-text"], "#111827"),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(rose["--primary-text"], rose["--primary-soft"]),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(rose["--on-primary"], rose["--primary"]),
    ).toBeGreaterThanOrEqual(4.5);
    expect(rose["--primary-dark"]).not.toBe(rose["--primary"]);
    expect(rose["--primary-border"]).not.toBe(indigo["--primary-border"]);

    const lightRose = buildThemeVariables("#e11d48", "light");
    expect(lightRose["--primary-soft"]).not.toBe(rose["--primary-soft"]);
  });

  it("escolhe texto de contraste adequado para cores primárias claras", () => {
    const yellow = buildThemeVariables("#facc15", "light");
    expect(yellow["--on-primary"]).toBe("#0b1120");
    expect(
      contrastRatio(yellow["--on-primary"], yellow["--primary"]),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(yellow["--primary-text"], "#ffffff"),
    ).toBeGreaterThanOrEqual(4.5);
    const darkYellow = buildThemeVariables("#facc15", "dark");
    expect(
      contrastRatio(darkYellow["--primary-text"], "#111827"),
    ).toBeGreaterThanOrEqual(4.5);
  });
});

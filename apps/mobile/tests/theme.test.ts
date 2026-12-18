import { describe, expect, it } from "vitest";

import {
  applyPrimaryColor,
  canLoadTenantTheme,
  darkColors,
  getThemeColors,
  isThemeMode,
  lightColors,
  normalizePrimaryColor,
  resolveThemeScheme,
  roleLabel,
  statusLabel,
  statusTone,
  THEME_MODE_STORAGE_KEY,
  type ThemeColors,
} from "../src/theme";

function relativeLuminance(hex: string): number {
  const channels = [1, 3, 5].map((index) => {
    const value = parseInt(hex.slice(index, index + 2), 16) / 255;
    return value <= 0.03928
      ? value / 12.92
      : Math.pow((value + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(foreground: string, background: string): number {
  const first = relativeLuminance(foreground);
  const second = relativeLuminance(background);
  return (
    (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
  );
}

describe("preferência de tema", () => {
  it("aceita somente os três modos suportados", () => {
    expect(isThemeMode("system")).toBe(true);
    expect(isThemeMode("light")).toBe(true);
    expect(isThemeMode("dark")).toBe(true);
    expect(isThemeMode("auto")).toBe(false);
    expect(isThemeMode(null)).toBe(false);
    expect(THEME_MODE_STORAGE_KEY).toBe("sora_theme_mode");
  });

  it("no modo automático acompanha o tema do aparelho", () => {
    expect(resolveThemeScheme("system", "dark")).toBe("dark");
    expect(resolveThemeScheme("system", "light")).toBe("light");
    expect(resolveThemeScheme("system", null)).toBe("light");
  });

  it("permite forçar claro ou escuro independente do aparelho", () => {
    expect(resolveThemeScheme("dark", "light")).toBe("dark");
    expect(resolveThemeScheme("light", "dark")).toBe("light");
  });
});

describe("paletas de tema", () => {
  it("separa as paletas clara e escura", () => {
    expect(getThemeColors("light")).toBe(lightColors);
    expect(getThemeColors("dark")).toBe(darkColors);
    expect(darkColors.bg).not.toBe(lightColors.bg);
    expect(darkColors.surface).not.toBe(lightColors.surface);
    expect(darkColors.text).not.toBe(lightColors.text);
  });

  it("mantém contraste legível nos dois temas", () => {
    const palettes: ThemeColors[] = [lightColors, darkColors];
    for (const palette of palettes) {
      expect(contrastRatio(palette.text, palette.bg)).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(palette.text, palette.surface),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(palette.muted, palette.surface),
      ).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(palette.white, palette.primary)).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });

  it("aplica tons de status conforme a paleta ativa", () => {
    expect(statusTone("CONFIRMED", darkColors)).toEqual({
      background: darkColors.successSoft,
      color: darkColors.success,
    });
    expect(statusTone("PENDING_DEPOSIT", darkColors)).toEqual({
      background: darkColors.warningSoft,
      color: darkColors.warning,
    });
    expect(statusTone("CANCELLED", darkColors)).toEqual({
      background: darkColors.neutralSoft,
      color: darkColors.muted,
    });
    expect(statusTone("NO_SHOW", darkColors)).toEqual({
      background: darkColors.dangerSoft,
      color: darkColors.danger,
    });
    expect(statusTone("SCHEDULED", darkColors)).toEqual({
      background: darkColors.primarySoft,
      color: darkColors.primaryText,
    });
  });
});

describe("cor primária do tenant no tema", () => {
  it("valida e normaliza apenas hex de 6 dígitos", () => {
    expect(normalizePrimaryColor("#0EA5E9")).toBe("#0ea5e9");
    expect(normalizePrimaryColor(" #123456 ")).toBe("#123456");
    expect(normalizePrimaryColor("#abc")).toBeNull();
    expect(normalizePrimaryColor("red")).toBeNull();
    expect(normalizePrimaryColor(null)).toBeNull();
  });

  it("aplica a cor do tenant preservando claro/escuro e contraste", () => {
    const light = getThemeColors("light", "#0ea5e9");
    const dark = getThemeColors("dark", "#0ea5e9");
    expect(light.primary).toBe("#0ea5e9");
    expect(dark.primary).toBe("#0ea5e9");
    expect(light.bg).toBe(lightColors.bg);
    expect(dark.bg).toBe(darkColors.bg);
    expect(light.bg).not.toBe(dark.bg);
    expect(
      contrastRatio(light.primaryText, light.surface),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(dark.primaryText, dark.surface),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(light.onPrimary, light.primary),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(dark.onPrimary, dark.primary),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("mantém a paleta padrão sem override ou com cor inválida", () => {
    expect(getThemeColors("light")).toBe(lightColors);
    expect(getThemeColors("dark")).toBe(darkColors);
    expect(getThemeColors("light", "invalid")).toBe(lightColors);
    expect(applyPrimaryColor(lightColors, "light", null)).toBe(lightColors);
  });

  it("carrega tema do tenant para todos os papéis autenticados", () => {
    expect(canLoadTenantTheme("OWNER")).toBe(true);
    expect(canLoadTenantTheme("ADMIN")).toBe(true);
    expect(canLoadTenantTheme("COLLABORATOR")).toBe(true);
    expect(canLoadTenantTheme("UNKNOWN")).toBe(false);
  });
});

describe("rótulos traduzíveis de papel e status", () => {
  it("mantém pt-BR como padrão e aceita locale explícito", () => {
    expect(roleLabel("OWNER")).toBe("Dono / Gestor");
    expect(roleLabel("OWNER", "en-US")).toBe("Owner / Manager");
    expect(statusLabel("CONFIRMED")).toBe("Confirmado");
    expect(statusLabel("CONFIRMED", "es-ES")).toBe("Confirmado");
    expect(statusLabel("COMPLETED", "en-US")).toBe("Completed");
    expect(statusLabel("UNKNOWN")).toBe("UNKNOWN");
  });
});

import { getActiveLocale, translate, type Locale } from "./i18n";

export type ThemeMode = "system" | "light" | "dark";
export type ColorScheme = "light" | "dark";

export type ThemeColors = {
  primary: string;
  primaryText: string;
  primaryDark: string;
  primarySoft: string;
  primaryBorder: string;
  onPrimary: string;
  bg: string;
  surface: string;
  surfaceAlt: string;
  inputBg: string;
  text: string;
  label: string;
  muted: string;
  border: string;
  divider: string;
  placeholder: string;
  disabledBg: string;
  danger: string;
  dangerSoft: string;
  dangerBorder: string;
  dangerStrong: string;
  success: string;
  successSoft: string;
  successSoftAlt: string;
  successBorder: string;
  successBorderSoft: string;
  successStrong: string;
  warning: string;
  warningSoft: string;
  warningBorder: string;
  warningText: string;
  neutralSoft: string;
  white: string;
};

export const DEFAULT_PRIMARY_COLOR = "#4f46e5";

export const lightColors: ThemeColors = {
  primary: DEFAULT_PRIMARY_COLOR,
  primaryText: DEFAULT_PRIMARY_COLOR,
  primaryDark: "#4338ca",
  primarySoft: "#eef2ff",
  primaryBorder: "#c7d2fe",
  onPrimary: "#ffffff",
  bg: "#f8fafc",
  surface: "#ffffff",
  surfaceAlt: "#f1f5f9",
  inputBg: "#f8fafc",
  text: "#0f172a",
  label: "#334155",
  muted: "#64748b",
  border: "#e2e8f0",
  divider: "#eef2f7",
  placeholder: "#94a3b8",
  disabledBg: "#cbd5e1",
  danger: "#dc2626",
  dangerSoft: "#fef2f2",
  dangerBorder: "#fecaca",
  dangerStrong: "#fee2e2",
  success: "#047857",
  successSoft: "#ecfdf5",
  successSoftAlt: "#f0fdf4",
  successBorder: "#bbf7d0",
  successBorderSoft: "#a7f3d0",
  successStrong: "#d1fae5",
  warning: "#b45309",
  warningSoft: "#fffbeb",
  warningBorder: "#fde68a",
  warningText: "#92400e",
  neutralSoft: "#f1f5f9",
  white: "#ffffff",
};

export const darkColors: ThemeColors = {
  primary: "#5f67ec",
  primaryText: "#a5b4fc",
  primaryDark: "#4f46e5",
  primarySoft: "#1e1b4b",
  primaryBorder: "#4338ca",
  onPrimary: "#ffffff",
  bg: "#0b1120",
  surface: "#111827",
  surfaceAlt: "#1e293b",
  inputBg: "#0f172a",
  text: "#f1f5f9",
  label: "#cbd5e1",
  muted: "#94a3b8",
  border: "#263244",
  divider: "#1e293b",
  placeholder: "#64748b",
  disabledBg: "#334155",
  danger: "#f87171",
  dangerSoft: "#3b1717",
  dangerBorder: "#7f1d1d",
  dangerStrong: "#7f1d1d",
  success: "#34d399",
  successSoft: "#052e1a",
  successSoftAlt: "#052e1a",
  successBorder: "#166534",
  successBorderSoft: "#166534",
  successStrong: "#064e3b",
  warning: "#fbbf24",
  warningSoft: "#3b2608",
  warningBorder: "#92400e",
  warningText: "#fde68a",
  neutralSoft: "#1e293b",
  white: "#ffffff",
};

/** Paleta padrão (clara) mantida para compatibilidade com testes e módulos puros. */
export const colors = lightColors;

export const THEME_MODE_STORAGE_KEY = "sora_theme_mode";

export function isThemeMode(value: string | null | undefined): value is ThemeMode {
  return value === "system" || value === "light" || value === "dark";
}

export function resolveThemeScheme(
  mode: ThemeMode,
  deviceScheme: ColorScheme | null | undefined,
): ColorScheme {
  if (mode === "system") {
    return deviceScheme === "dark" ? "dark" : "light";
  }
  return mode;
}

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export function normalizePrimaryColor(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return HEX_COLOR_PATTERN.test(trimmed) ? trimmed.toLowerCase() : null;
}

function parseHex(hex: string): { r: number; g: number; b: number } {
  return {
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
  };
}

function toHex(rgb: { r: number; g: number; b: number }): string {
  const channel = (value: number) =>
    Math.max(0, Math.min(255, Math.round(value)))
      .toString(16)
      .padStart(2, "0");
  return `#${channel(rgb.r)}${channel(rgb.g)}${channel(rgb.b)}`;
}

function mixHex(from: string, to: string, weight: number): string {
  const first = parseHex(from);
  const second = parseHex(to);
  const ratio = Math.max(0, Math.min(1, weight));
  return toHex({
    r: first.r + (second.r - first.r) * ratio,
    g: first.g + (second.g - first.g) * ratio,
    b: first.b + (second.b - first.b) * ratio,
  });
}

function relativeLuminance(hex: string): number {
  const rgb = parseHex(hex);
  const channels = [rgb.r, rgb.g, rgb.b].map((value) => {
    const normalized = value / 255;
    return normalized <= 0.03928
      ? normalized / 12.92
      : Math.pow((normalized + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

export function contrastRatio(foreground: string, background: string): number {
  const first = relativeLuminance(foreground);
  const second = relativeLuminance(background);
  return (
    (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
  );
}

function readableTextColor(
  foreground: string,
  backgrounds: string[],
  preferDarker: boolean,
): string {
  const target = preferDarker ? "#000000" : "#ffffff";
  for (let step = 0; step <= 20; step += 1) {
    const candidate = mixHex(foreground, target, (step / 20) * 0.85);
    if (
      backgrounds.every(
        (background) => contrastRatio(candidate, background) >= 4.5,
      )
    ) {
      return candidate;
    }
  }
  return contrastRatio(target, backgrounds[0]) >= 4.5
    ? target
    : foreground;
}

function onPrimaryColor(primary: string): string {
  return contrastRatio("#ffffff", primary) >= contrastRatio("#0f172a", primary)
    ? "#ffffff"
    : "#0f172a";
}

export function applyPrimaryColor(
  base: ThemeColors,
  scheme: ColorScheme,
  primaryColor: string | null | undefined,
): ThemeColors {
  const primary = normalizePrimaryColor(primaryColor);
  if (!primary) return base;
  const primarySoft =
    scheme === "dark"
      ? mixHex(primary, base.surface, 0.82)
      : mixHex(primary, "#ffffff", 0.9);
  const primaryBorder =
    scheme === "dark"
      ? mixHex(primary, base.surface, 0.55)
      : mixHex(primary, "#ffffff", 0.72);
  const primaryText = readableTextColor(
    primary,
    [base.surface, base.bg, primarySoft],
    scheme === "light",
  );
  return {
    ...base,
    primary,
    primaryDark:
      scheme === "dark"
        ? mixHex(primary, "#000000", 0.18)
        : mixHex(primary, "#000000", 0.14),
    primaryText,
    primarySoft,
    primaryBorder,
    onPrimary: onPrimaryColor(primary),
  };
}

export function getThemeColors(
  scheme: ColorScheme,
  primaryColor?: string | null,
): ThemeColors {
  const base = scheme === "dark" ? darkColors : lightColors;
  if (!primaryColor) return base;
  return applyPrimaryColor(base, scheme, primaryColor);
}

export function canLoadTenantTheme(role: string): boolean {
  return role === "OWNER" || role === "ADMIN" || role === "COLLABORATOR";
}

export const ROLE_LABEL: Record<string, string> = {
  OWNER: "Dono / Gestor",
  ADMIN: "Administrador",
  COLLABORATOR: "Colaborador",
};

export const STATUS_LABEL: Record<string, string> = {
  SCHEDULED: "Agendado",
  PENDING_DEPOSIT: "Aguardando sinal",
  CONFIRMED: "Confirmado",
  CANCELLED: "Cancelado",
  EXPIRED: "Expirado",
  COMPLETED: "Concluído",
  NO_SHOW: "Faltou",
};

export function roleLabel(
  role: string,
  locale: Locale = getActiveLocale(),
): string {
  return translate(locale, `role.${role}`, ROLE_LABEL[role] ?? role);
}

export function statusLabel(
  status: string,
  locale: Locale = getActiveLocale(),
): string {
  return translate(locale, `status.${status}`, STATUS_LABEL[status] ?? status);
}

export function statusTone(
  status: string,
  palette: ThemeColors = lightColors,
): {
  background: string;
  color: string;
} {
  if (status === "CONFIRMED" || status === "COMPLETED") {
    return { background: palette.successSoft, color: palette.success };
  }
  if (status === "PENDING_DEPOSIT") {
    return { background: palette.warningSoft, color: palette.warning };
  }
  if (status === "CANCELLED" || status === "EXPIRED") {
    return { background: palette.neutralSoft, color: palette.muted };
  }
  if (status === "NO_SHOW") {
    return { background: palette.dangerSoft, color: palette.danger };
  }
  return { background: palette.primarySoft, color: palette.primaryText };
}

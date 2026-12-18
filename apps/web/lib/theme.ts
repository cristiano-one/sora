export type ThemeMode = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export type ThemeCssVariables = {
  "--primary": string;
  "--primary-text": string;
  "--primary-dark": string;
  "--primary-soft": string;
  "--primary-border": string;
  "--primary-soft-border": string;
  "--on-primary": string;
};

export const THEME_MODE_STORAGE_KEY = "sora.theme_mode";
const DEFAULT_PRIMARY = "#4f46e5";
const WHITE = "#ffffff";
const DARK_TEXT = "#0b1120";
const DARK_SURFACE = "#111827";
const DARK_TINT_BASE = "#0f172a";
const MIN_TEXT_CONTRAST = 4.5;

type Rgb = { r: number; g: number; b: number };

export function isThemeMode(value: string | null | undefined): value is ThemeMode {
  return value === "system" || value === "light" || value === "dark";
}

export function resolveTheme(
  mode: ThemeMode,
  systemPrefersDark: boolean,
): ResolvedTheme {
  if (mode === "system") {
    return systemPrefersDark ? "dark" : "light";
  }
  return mode;
}

export function normalizeHexColor(
  input: string,
  fallback: string = DEFAULT_PRIMARY,
): string {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(input.trim());
  if (!match) return fallback.toLowerCase();
  const raw = match[1].toLowerCase();
  if (raw.length === 3) {
    return `#${raw
      .split("")
      .map((char) => `${char}${char}`)
      .join("")}`;
  }
  return `#${raw}`;
}

function hexToRgb(hex: string): Rgb {
  const normalized = normalizeHexColor(hex);
  return {
    r: Number.parseInt(normalized.slice(1, 3), 16),
    g: Number.parseInt(normalized.slice(3, 5), 16),
    b: Number.parseInt(normalized.slice(5, 7), 16),
  };
}

function rgbToHex({ r, g, b }: Rgb): string {
  const toHex = (value: number) =>
    Math.max(0, Math.min(255, Math.round(value)))
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function mixRgb(first: Rgb, second: Rgb, firstWeight: number): Rgb {
  const weight = Math.max(0, Math.min(1, firstWeight));
  return {
    r: first.r * weight + second.r * (1 - weight),
    g: first.g * weight + second.g * (1 - weight),
    b: first.b * weight + second.b * (1 - weight),
  };
}

function mixHex(base: string, target: string, baseWeight: number): string {
  return rgbToHex(mixRgb(hexToRgb(base), hexToRgb(target), baseWeight));
}

function channelLuminance(value: number): number {
  const normalized = value / 255;
  return normalized <= 0.03928
    ? normalized / 12.92
    : ((normalized + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  return (
    0.2126 * channelLuminance(r) +
    0.7152 * channelLuminance(g) +
    0.0722 * channelLuminance(b)
  );
}

export function contrastRatio(foreground: string, background: string): number {
  const first = relativeLuminance(foreground);
  const second = relativeLuminance(background);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

function contrastRatioRgb(first: Rgb, second: Rgb): number {
  return contrastRatio(rgbToHex(first), rgbToHex(second));
}

function pickOnPrimary(primary: string): string {
  return contrastRatio(WHITE, primary) >= contrastRatio(DARK_TEXT, primary)
    ? WHITE
    : DARK_TEXT;
}

function ensureContrastDark(base: Rgb, background: Rgb): Rgb {
  let candidate = base;
  for (let step = 0; step < 20; step += 1) {
    if (contrastRatioRgb(candidate, background) >= MIN_TEXT_CONTRAST) {
      return candidate;
    }
    candidate = mixRgb(candidate, hexToRgb("#000000"), 0.85);
  }
  return candidate;
}

function ensureContrastLight(base: Rgb, background: Rgb): Rgb {
  let candidate = base;
  for (let step = 0; step < 20; step += 1) {
    if (contrastRatioRgb(candidate, background) >= MIN_TEXT_CONTRAST) {
      return candidate;
    }
    candidate = mixRgb(candidate, hexToRgb(WHITE), 0.85);
  }
  return candidate;
}

function deriveHover(base: Rgb, onPrimary: string): Rgb {
  const onPrimaryRgb = hexToRgb(onPrimary);
  const darker = mixRgb(base, hexToRgb("#000000"), 0.85);
  const lighter = mixRgb(base, hexToRgb(WHITE), 0.85);
  const candidates =
    onPrimary === WHITE ? [darker, lighter] : [lighter, darker];
  const valid = candidates.find(
    (candidate) =>
      contrastRatioRgb(candidate, onPrimaryRgb) >= MIN_TEXT_CONTRAST,
  );
  return valid ?? candidates[0];
}

/**
 * Gera as variáveis derivadas do tema primário do tenant para claro/escuro.
 *
 * O valor `--primary` continua sendo a cor escolhida pela clínica; os demais
 * tokens são derivados com contraste garantido contra as superfícies do modo.
 */
export function buildThemeVariables(
  primaryColor: string,
  theme: ResolvedTheme,
): ThemeCssVariables {
  const primary = normalizeHexColor(primaryColor);
  const base = hexToRgb(primary);
  const onPrimary = pickOnPrimary(primary);
  const hover = rgbToHex(deriveHover(base, onPrimary));

  if (theme === "dark") {
    const surface = hexToRgb(DARK_SURFACE);
    const tintBase = hexToRgb(DARK_TINT_BASE);
    const text = rgbToHex(
      ensureContrastLight(mixRgb(base, hexToRgb(WHITE), 0.35), surface),
    );
    return {
      "--primary": primary,
      "--primary-text": text,
      "--primary-dark": hover,
      "--primary-soft": rgbToHex(mixRgb(base, tintBase, 0.2)),
      "--primary-border": rgbToHex(mixRgb(base, tintBase, 0.55)),
      "--primary-soft-border": rgbToHex(mixRgb(base, tintBase, 0.32)),
      "--on-primary": onPrimary,
    };
  }

  const white = hexToRgb(WHITE);
  const text = rgbToHex(ensureContrastDark(base, white));
  return {
    "--primary": primary,
    "--primary-text": text,
    "--primary-dark": hover,
    "--primary-soft": rgbToHex(mixRgb(base, white, 0.1)),
    "--primary-border": rgbToHex(mixRgb(base, white, 0.38)),
    "--primary-soft-border": rgbToHex(mixRgb(base, white, 0.18)),
    "--on-primary": onPrimary,
  };
}

export function readStoredThemeMode(): ThemeMode {
  if (typeof window === "undefined") return "system";
  try {
    const stored = window.localStorage.getItem(THEME_MODE_STORAGE_KEY);
    return isThemeMode(stored) ? stored : "system";
  } catch {
    return "system";
  }
}

export function writeStoredThemeMode(mode: ThemeMode): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(THEME_MODE_STORAGE_KEY, mode);
  } catch {
    // Preferência aplicada na sessão mesmo se o armazenamento falhar.
  }
}

export function applyThemeToDocument(
  theme: ResolvedTheme,
  root: HTMLElement | null = typeof document !== "undefined"
    ? document.documentElement
    : null,
): void {
  if (!root) return;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
}

import * as SecureStore from "expo-secure-store";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useColorScheme } from "react-native";

import { getTenantAppearance, type Me } from "./api";
import { useI18n } from "./I18nProvider";
import { normalizeLocale } from "./i18n";
import {
  canLoadTenantTheme,
  getThemeColors,
  isThemeMode,
  normalizePrimaryColor,
  resolveThemeScheme,
  THEME_MODE_STORAGE_KEY,
  type ColorScheme,
  type ThemeColors,
  type ThemeMode,
} from "./theme";
import { createUi, type UiStyles } from "./ui";

type ThemeContextValue = {
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
  scheme: ColorScheme;
  isDark: boolean;
  colors: ThemeColors;
  ui: UiStyles;
  tenantPrimaryColor: string | null;
  applyTenantTheme: (user: Pick<Me, "role"> | null) => Promise<void>;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export async function loadThemeMode(): Promise<ThemeMode> {
  try {
    const stored = await SecureStore.getItemAsync(THEME_MODE_STORAGE_KEY);
    return isThemeMode(stored) ? stored : "system";
  } catch {
    return "system";
  }
}

export async function saveThemeMode(mode: ThemeMode): Promise<void> {
  try {
    await SecureStore.setItemAsync(THEME_MODE_STORAGE_KEY, mode);
  } catch {
    // Preferência aplicada na sessão mesmo se o armazenamento seguro falhar.
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const { setLocale } = useI18n();
  const deviceScheme = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode>("system");
  const [tenantPrimaryColor, setTenantPrimaryColor] = useState<string | null>(
    null,
  );
  const tenantThemeRequest = useRef(0);

  useEffect(() => {
    let active = true;
    loadThemeMode().then((stored) => {
      if (active) setModeState(stored);
    });
    return () => {
      active = false;
    };
  }, []);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    void saveThemeMode(next);
  }, []);

  const applyTenantTheme = useCallback(
    async (user: Pick<Me, "role"> | null) => {
      const requestId = tenantThemeRequest.current + 1;
      tenantThemeRequest.current = requestId;
      if (!user || !canLoadTenantTheme(user.role)) {
        setTenantPrimaryColor(null);
        return;
      }
      try {
        const appearance = await getTenantAppearance();
        if (requestId !== tenantThemeRequest.current) return;
        setTenantPrimaryColor(
          normalizePrimaryColor(appearance.theme_primary_color),
        );
        if (appearance.locale) {
          setLocale(normalizeLocale(appearance.locale));
        }
      } catch {
        if (requestId !== tenantThemeRequest.current) return;
        // Mantém a paleta padrão se a clínica não puder carregar o tema.
        setTenantPrimaryColor(null);
      }
    },
    [setLocale],
  );

  const scheme = resolveThemeScheme(mode, deviceScheme);
  const colors = useMemo(
    () => getThemeColors(scheme, tenantPrimaryColor),
    [scheme, tenantPrimaryColor],
  );
  const ui = useMemo(() => createUi(colors), [colors]);
  const value = useMemo<ThemeContextValue>(
    () => ({
      mode,
      setMode,
      scheme,
      isDark: scheme === "dark",
      colors,
      ui,
      tenantPrimaryColor,
      applyTenantTheme,
    }),
    [
      applyTenantTheme,
      colors,
      mode,
      scheme,
      setMode,
      tenantPrimaryColor,
      ui,
    ],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext);
  if (!value) {
    throw new Error("useTheme deve ser usado dentro de ThemeProvider.");
  }
  return value;
}

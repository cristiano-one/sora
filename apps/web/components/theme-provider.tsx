"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import {
  applyThemeToDocument,
  readStoredThemeMode,
  resolveTheme,
  writeStoredThemeMode,
  type ResolvedTheme,
  type ThemeMode,
} from "@/lib/theme";

type ThemeContextValue = {
  mode: ThemeMode;
  resolvedTheme: ResolvedTheme;
  setMode: (mode: ThemeMode) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>("system");
  const [systemPrefersDark, setSystemPrefersDark] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setModeState(readStoredThemeMode());

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const updateSystem = (prefersDark: boolean) => {
      setSystemPrefersDark(prefersDark);
    };
    updateSystem(media.matches);
    setReady(true);

    const handleChange = (event: MediaQueryListEvent) => {
      updateSystem(event.matches);
    };
    media.addEventListener("change", handleChange);
    return () => media.removeEventListener("change", handleChange);
  }, []);

  const resolvedTheme = resolveTheme(mode, systemPrefersDark);

  useEffect(() => {
    if (!ready) return;
    applyThemeToDocument(resolvedTheme);
  }, [ready, resolvedTheme]);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    writeStoredThemeMode(next);
  }, []);

  return (
    <ThemeContext.Provider value={{ mode, resolvedTheme, setMode }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext);
  if (!value) {
    throw new Error("useTheme deve ser usado dentro de ThemeProvider.");
  }
  return value;
}

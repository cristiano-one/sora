import * as SecureStore from "expo-secure-store";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import {
  DEFAULT_LOCALE,
  LOCALE_STORAGE_KEY,
  normalizeLocale,
  setActiveLocale,
  translate,
  type Locale,
} from "./i18n";

type I18nContextValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string, fallback?: string) => string;
};

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(DEFAULT_LOCALE);
  // Mantém os formatadores puros (datas/horas) sincronizados com o locale ativo.
  setActiveLocale(locale);

  useEffect(() => {
    let active = true;
    SecureStore.getItemAsync(LOCALE_STORAGE_KEY)
      .then((stored) => {
        if (active && stored) setLocaleState(normalizeLocale(stored));
      })
      .catch(() => {
        // Mantém pt-BR como padrão.
      });
    return () => {
      active = false;
    };
  }, []);

  const setLocale = useCallback((next: Locale) => {
    const normalized = normalizeLocale(next);
    setActiveLocale(normalized);
    setLocaleState(normalized);
    void SecureStore.setItemAsync(LOCALE_STORAGE_KEY, normalized).catch(
      () => {
        // Preferência aplicada na sessão mesmo se o armazenamento falhar.
      },
    );
  }, []);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      t: (key, fallback) => translate(locale, key, fallback),
    }),
    [locale, setLocale],
  );

  return (
    <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  const value = useContext(I18nContext);
  if (!value) {
    throw new Error("useI18n deve ser usado dentro de I18nProvider.");
  }
  return value;
}

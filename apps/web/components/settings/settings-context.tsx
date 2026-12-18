"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { useI18n } from "@/components/i18n-provider";
import {
  ApiError,
  getMe,
  getTenantSettings,
  updateTenantSettings,
  type Me,
  type TenantSettings,
  type TenantSettingsUpdate,
} from "@/lib/api";
import { normalizeLocale } from "@/lib/i18n";

type SettingsContextValue = {
  me: Me | null;
  settings: TenantSettings | null;
  loading: boolean;
  saving: boolean;
  error: string | null;
  notice: string | null;
  save: (changes: TenantSettingsUpdate) => Promise<TenantSettings | null>;
  setError: (value: string | null) => void;
};

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const { setLocale, t } = useI18n();
  const tRef = useRef(t);
  const [me, setMe] = useState<Me | null>(null);
  const [settings, setSettings] = useState<TenantSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    tRef.current = t;
  }, [t]);

  useEffect(() => {
    let active = true;
    getMe()
      .then(async (user) => {
        if (!active) return;
        setMe(user);
        if (user.role !== "OWNER" && user.role !== "ADMIN") return;
        const data = await getTenantSettings();
        if (active) {
          setSettings(data);
          setLocale(normalizeLocale(data.locale));
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof ApiError
            ? err.message
            : tRef.current("settings.loadError"),
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [setLocale]);

  const save = useCallback(
    async (changes: TenantSettingsUpdate) => {
      setSaving(true);
      setError(null);
      setNotice(null);
      try {
        const saved = await updateTenantSettings(changes);
        setSettings(saved);
        if (saved.locale) setLocale(normalizeLocale(saved.locale));
        setNotice(t("settings.saved"));
        window.dispatchEvent(
          new CustomEvent<string>("sora-theme", {
            detail: saved.theme_primary_color,
          }),
        );
        return saved;
      } catch (err) {
        setError(
          err instanceof ApiError ? err.message : t("settings.saveError"),
        );
        return null;
      } finally {
        setSaving(false);
      }
    },
    [setLocale, t],
  );

  return (
    <SettingsContext.Provider
      value={{
        me,
        settings,
        loading,
        saving,
        error,
        notice,
        save,
        setError,
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings(): SettingsContextValue {
  const value = useContext(SettingsContext);
  if (!value) {
    throw new Error("useSettings deve ser usado dentro de SettingsProvider");
  }
  return value;
}

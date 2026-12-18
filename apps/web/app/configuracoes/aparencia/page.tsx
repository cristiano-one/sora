"use client";

import { useEffect, useState, type FormEvent } from "react";

import { InfoHint } from "@/components/info-hint";
import { useI18n } from "@/components/i18n-provider";
import { useSettings } from "@/components/settings/settings-context";
import { useTheme } from "@/components/theme-provider";
import { LOCALES, normalizeLocale, type Locale } from "@/lib/i18n";
import { buildThemeVariables, type ThemeMode } from "@/lib/theme";

const DISPLAY_MODE_OPTIONS: {
  mode: ThemeMode;
  labelKey: string;
  descriptionKey: string;
}[] = [
  {
    mode: "system",
    labelKey: "appearance.modeAuto",
    descriptionKey: "appearance.modeAutoDescription",
  },
  {
    mode: "light",
    labelKey: "appearance.modeLight",
    descriptionKey: "appearance.modeLightDescription",
  },
  {
    mode: "dark",
    labelKey: "appearance.modeDark",
    descriptionKey: "appearance.modeDarkDescription",
  },
];

export default function AppearanceSettingsPage() {
  const { settings, saving, error, notice, save } = useSettings();
  const { mode, setMode, resolvedTheme } = useTheme();
  const { t } = useI18n();
  const [themeColor, setThemeColor] = useState("#4f46e5");
  const [locale, setLocale] = useState<Locale>("pt-BR");

  useEffect(() => {
    if (!settings) return;
    setThemeColor(settings.theme_primary_color);
    setLocale(normalizeLocale(settings.locale));
  }, [settings]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await save({ theme_primary_color: themeColor });
  }

  async function handleLanguageSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await save({ locale });
  }

  if (!settings) {
    return (
      <div className="page">
        <p className={error ? "error" : "table-empty"}>
          {error ?? t("settings.loading")}
        </p>
      </div>
    );
  }

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>{t("appearance.title")}</h1>
          <p>{t("appearance.subtitle")}</p>
        </div>
      </header>

      {error ? <p className="error">{error}</p> : null}
      {notice ? <p className="public-notice">{notice}</p> : null}

      <section className="panel theme-mode-panel">
        <div className="panel-title">
          <h2>{t("appearance.languageTitle")}</h2>
        </div>
        <p>{t("appearance.languageDescription")}</p>
        <form onSubmit={handleLanguageSubmit}>
          <div className="field">
            <div className="field-label-row">
              <label htmlFor="system-locale">
                {t("appearance.languageLabel")}
              </label>
              <InfoHint
                text={t("appearance.languageHint")}
                label={t("appearance.languageTitle")}
              />
            </div>
            <select
              id="system-locale"
              value={locale}
              onChange={(event) =>
                setLocale(normalizeLocale(event.target.value))
              }
            >
              {LOCALES.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.label}
                </option>
              ))}
            </select>
            <span className="muted-small">
              {t("appearance.languageHint")}
            </span>
          </div>
          <button className="button" type="submit" disabled={saving}>
            {saving ? t("common.saving") : t("appearance.saveLanguage")}
          </button>
        </form>
      </section>

      <section className="panel theme-mode-panel">
        <div className="panel-title">
          <h2>{t("appearance.displayModeTitle")}</h2>
        </div>
        <p>{t("appearance.displayModeDescription")}</p>
        <div
          className="theme-mode-options"
          role="radiogroup"
          aria-label={t("appearance.displayModeTitle")}
        >
          {DISPLAY_MODE_OPTIONS.map((option) => {
            const active = mode === option.mode;
            return (
              <button
                key={option.mode}
                type="button"
                role="radio"
                aria-checked={active}
                className={`theme-mode-option ${active ? "active" : ""}`}
                onClick={() => setMode(option.mode)}
              >
                <span className="theme-mode-option-check" aria-hidden="true">
                  {active ? "✓" : ""}
                </span>
                <span>
                  <strong>{t(option.labelKey)}</strong>
                  <span>{t(option.descriptionKey)}</span>
                </span>
              </button>
            );
          })}
        </div>
        <p className="theme-mode-hint">{t("appearance.modeHint")}</p>
      </section>

      <div className="admin-grid">
        <section className="panel">
          <div className="panel-title">
            <h2>{t("appearance.systemThemeTitle")}</h2>
          </div>
          <form onSubmit={handleSubmit}>
            <div className="field">
              <label htmlFor="theme-color">
                {t("appearance.primaryColor")}
              </label>
              <div className="color-row">
                <input
                  id="theme-color"
                  type="color"
                  value={themeColor}
                  onChange={(event) => setThemeColor(event.target.value)}
                />
                <input
                  aria-label={t("appearance.colorCode")}
                  value={themeColor}
                  onChange={(event) => setThemeColor(event.target.value)}
                  maxLength={7}
                />
              </div>
            </div>
            <button className="button" type="submit" disabled={saving}>
              {saving ? t("common.saving") : t("appearance.save")}
            </button>
          </form>
        </section>

        <section className="panel">
          <div className="panel-title">
            <h2>{t("appearance.previewTitle")}</h2>
          </div>
          <div
            className="theme-preview"
            style={{
              background: themeColor,
              color: buildThemeVariables(themeColor, resolvedTheme)[
                "--on-primary"
              ],
            }}
          >
            <span>Sora Studio</span>
            <strong>{t("appearance.previewHeading")}</strong>
            <small>{t("appearance.previewSubtitle")}</small>
          </div>
        </section>
      </div>
    </div>
  );
}

"use client";

import { useEffect, useState, type FormEvent } from "react";

import { useI18n } from "@/components/i18n-provider";
import { InfoHint } from "@/components/info-hint";
import { useSettings } from "@/components/settings/settings-context";

export default function AgendaSettingsPage() {
  const { settings, saving, error, notice, save } = useSettings();
  const { t } = useI18n();
  const [threshold, setThreshold] = useState("");
  const [depositAmount, setDepositAmount] = useState("");

  useEffect(() => {
    if (!settings) return;
    setThreshold(
      settings.deposit_score_threshold === null
        ? ""
        : String(settings.deposit_score_threshold),
    );
    setDepositAmount(settings.deposit_amount_low_score ?? "");
  }, [settings]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await save({
      deposit_score_threshold:
        threshold.trim() === "" ? null : Number(threshold),
      deposit_amount_low_score:
        depositAmount.trim() === "" ? null : depositAmount.trim(),
    });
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
          <h1>{t("settings.agenda.title")}</h1>
          <p>{t("settings.agenda.subtitle")}</p>
        </div>
      </header>

      {error ? <p className="error">{error}</p> : null}
      {notice ? <p className="public-notice">{notice}</p> : null}

      <section className="panel">
        <div className="panel-title">
          <h2>{t("settings.agenda.panelTitle")}</h2>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="form-grid">
            <div className="field">
              <div className="field-label-row">
                <label htmlFor="score-threshold">
                  {t("settings.agenda.scoreLabel")}
                </label>
                <InfoHint
                  text={t("settings.agenda.scoreHint")}
                  label={t("settings.agenda.scoreHelpLabel")}
                />
              </div>
              <input
                id="score-threshold"
                type="number"
                min={0}
                max={100}
                value={threshold}
                onChange={(event) => setThreshold(event.target.value)}
                placeholder={t("settings.agenda.scorePlaceholder")}
              />
            </div>
            <div className="field">
              <div className="field-label-row">
                <label htmlFor="score-deposit">
                  {t("settings.agenda.depositLabel")}
                </label>
                <InfoHint
                  text={t("settings.agenda.depositHint")}
                  label={t("settings.agenda.depositHelpLabel")}
                />
              </div>
              <input
                id="score-deposit"
                inputMode="decimal"
                value={depositAmount}
                onChange={(event) => setDepositAmount(event.target.value)}
                placeholder={t("settings.agenda.depositPlaceholder")}
              />
            </div>
          </div>
          <p className="muted-small">{t("settings.agenda.note")}</p>
          <button className="button" type="submit" disabled={saving}>
            {saving ? t("common.saving") : t("settings.agenda.save")}
          </button>
        </form>
      </section>
    </div>
  );
}

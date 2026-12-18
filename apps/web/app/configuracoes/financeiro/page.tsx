"use client";

import { useEffect, useState, type FormEvent } from "react";

import { useI18n } from "@/components/i18n-provider";
import { InfoHint } from "@/components/info-hint";
import { useSettings } from "@/components/settings/settings-context";

export default function FinanceSettingsPage() {
  const { me, settings, saving, error, notice, save } = useSettings();
  const { t } = useI18n();
  const [enableTithe, setEnableTithe] = useState(false);
  const [tithePercentage, setTithePercentage] = useState("10.00");
  const [offeringAmount, setOfferingAmount] = useState("0.00");
  const [fiscalEnabled, setFiscalEnabled] = useState(false);
  const [fiscalProvider, setFiscalProvider] = useState("mock");
  const [fiscalMunicipality, setFiscalMunicipality] = useState("");
  const [fiscalServiceCode, setFiscalServiceCode] = useState("");
  const [fiscalEmail, setFiscalEmail] = useState("");

  useEffect(() => {
    if (!settings) return;
    setEnableTithe(settings.enable_tithe_and_offering);
    setTithePercentage(settings.tithe_percentage);
    setOfferingAmount(settings.offering_amount);
    setFiscalEnabled(settings.fiscal_enabled);
    setFiscalProvider(settings.fiscal_provider);
    setFiscalMunicipality(settings.fiscal_municipality ?? "");
    setFiscalServiceCode(settings.fiscal_service_code ?? "");
    setFiscalEmail(settings.fiscal_email ?? "");
  }, [settings]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await save({
      enable_tithe_and_offering: enableTithe,
      tithe_percentage: tithePercentage,
      offering_amount: offeringAmount,
      fiscal_enabled: fiscalEnabled,
      fiscal_provider: fiscalProvider,
      fiscal_municipality: fiscalMunicipality.trim() || null,
      fiscal_service_code: fiscalServiceCode.trim() || null,
      fiscal_email: fiscalEmail.trim() || null,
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
          <h1>{t("settings.finance.title")}</h1>
          <p>{t("settings.finance.subtitle")}</p>
        </div>
      </header>

      {error ? <p className="error">{error}</p> : null}
      {notice ? <p className="public-notice">{notice}</p> : null}

      {me?.role !== "OWNER" ? (
        <p className="error">{t("settings.finance.ownerOnly")}</p>
      ) : (
        <section className="panel">
          <div className="panel-title">
            <h2>{t("settings.finance.titheTitle")}</h2>
          </div>
          <form onSubmit={handleSubmit}>
            <div className="checkbox-field">
              <input
                id="enable-tithe"
                type="checkbox"
                checked={enableTithe}
                onChange={(event) => setEnableTithe(event.target.checked)}
              />
              <label htmlFor="enable-tithe">
                {t("settings.finance.enableTithe")}
              </label>
            </div>

            {enableTithe ? (
              <div className="form-grid">
                <div className="field">
                  <div className="field-label-row">
                    <label htmlFor="tithe-percentage">
                      {t("settings.finance.tithePercentage")}
                    </label>
                    <InfoHint
                      text={t("settings.finance.titheHint")}
                      label={t("settings.finance.titheHelpLabel")}
                    />
                  </div>
                  <input
                    id="tithe-percentage"
                    inputMode="decimal"
                    value={tithePercentage}
                    onChange={(event) =>
                      setTithePercentage(event.target.value)
                    }
                  />
                </div>
                <div className="field">
                  <div className="field-label-row">
                    <label htmlFor="offering-amount">
                      {t("settings.finance.offeringLabel")}
                    </label>
                    <InfoHint
                      text={t("settings.finance.offeringHint")}
                      label={t("settings.finance.offeringHelpLabel")}
                    />
                  </div>
                  <input
                    id="offering-amount"
                    inputMode="decimal"
                    value={offeringAmount}
                    onChange={(event) => setOfferingAmount(event.target.value)}
                  />
                </div>
              </div>
            ) : null}

            <p className="muted-small">{t("settings.finance.note")}</p>
            <div className="panel-title section-gap">
              <h2>{t("settings.finance.nfseTitle")}</h2>
              <InfoHint
                text={t("settings.finance.nfseHint")}
                label={t("settings.finance.nfseHelpLabel")}
              />
            </div>
            <div className="checkbox-field">
              <input
                id="fiscal-enabled"
                type="checkbox"
                checked={fiscalEnabled}
                onChange={(event) => setFiscalEnabled(event.target.checked)}
              />
              <label htmlFor="fiscal-enabled">
                {t("settings.finance.enableNfse")}
              </label>
            </div>
            {fiscalEnabled ? (
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="fiscal-provider">
                    {t("settings.finance.provider")}
                  </label>
                  <select
                    id="fiscal-provider"
                    value={fiscalProvider}
                    onChange={(event) => setFiscalProvider(event.target.value)}
                  >
                    <option value="mock">
                      {t("settings.finance.providerMock")}
                    </option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="fiscal-municipality">
                    {t("settings.finance.municipality")}
                  </label>
                  <input
                    id="fiscal-municipality"
                    value={fiscalMunicipality}
                    onChange={(event) =>
                      setFiscalMunicipality(event.target.value)
                    }
                  />
                </div>
                <div className="field">
                  <label htmlFor="fiscal-service-code">
                    {t("settings.finance.serviceCode")}
                  </label>
                  <input
                    id="fiscal-service-code"
                    value={fiscalServiceCode}
                    onChange={(event) =>
                      setFiscalServiceCode(event.target.value)
                    }
                  />
                </div>
                <div className="field">
                  <label htmlFor="fiscal-email">
                    {t("settings.finance.fiscalEmail")}
                  </label>
                  <input
                    id="fiscal-email"
                    type="email"
                    value={fiscalEmail}
                    onChange={(event) => setFiscalEmail(event.target.value)}
                  />
                </div>
              </div>
            ) : null}
            <button className="button" type="submit" disabled={saving}>
              {saving ? t("common.saving") : t("settings.finance.save")}
            </button>
          </form>
        </section>
      )}
    </div>
  );
}

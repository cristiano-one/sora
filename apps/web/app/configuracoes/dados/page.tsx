"use client";

import { useState } from "react";

import { useI18n } from "@/components/i18n-provider";
import { useSettings } from "@/components/settings/settings-context";
import { ApiError, getTenantExport } from "@/lib/api";
import { profileOption } from "@/lib/profiles";

export default function DataSettingsPage() {
  const { me, setError } = useSettings();
  const { t } = useI18n();
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleExport() {
    setError(null);
    setNotice(null);
    setExporting(true);
    try {
      const data = await getTenantExport();
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: "application/json;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `sora-dados-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setNotice(t("privacy.exported"));
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : t("privacy.exportError"),
      );
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>{t("privacy.title")}</h1>
          <p>{t("privacy.subtitle")}</p>
        </div>
      </header>

      {notice ? <p className="public-notice">{notice}</p> : null}

      <div className="admin-grid">
        <section className="panel">
          <div className="panel-title">
            <h2>{t("privacy.businessProfileTitle")}</h2>
          </div>
          <p>
            <span className="pill pill-active">
              {me
                ? t(
                    `privacy.profile.${me.business_profile}`,
                    undefined,
                    profileOption(me.business_profile).label,
                  )
                : "—"}
            </span>
          </p>
          <p className="muted-small">{t("privacy.businessProfileNote")}</p>
        </section>

        <section className="panel">
          <div className="panel-title">
            <h2>{t("privacy.portabilityTitle")}</h2>
          </div>
          <p className="subtitle">{t("privacy.portabilitySubtitle")}</p>
          {me?.role === "OWNER" ? (
            <button
              className="button"
              type="button"
              onClick={handleExport}
              disabled={exporting}
            >
              {exporting
                ? t("privacy.generating")
                : t("privacy.exportButton")}
            </button>
          ) : (
            <p className="error">{t("privacy.ownerOnly")}</p>
          )}
        </section>
      </div>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";

import { AppShell } from "@/components/app-shell";
import { useI18n } from "@/components/i18n-provider";
import {
  ApiError,
  getMyCommission,
  getMyCommissionRule,
  type CommissionSummary,
  type MyCommissionRule,
} from "@/lib/api";
import { todayInTenant } from "@/lib/agenda";
import { formatPrice } from "@/lib/public";

export default function MyCommissionPage() {
  const { t } = useI18n();
  const today = todayInTenant();
  const [fromDate, setFromDate] = useState(`${today.slice(0, 7)}-01`);
  const [toDate, setToDate] = useState(today);
  const [summary, setSummary] = useState<CommissionSummary | null>(null);
  const [rule, setRule] = useState<MyCommissionRule | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [summaryData, ruleData] = await Promise.all([
        getMyCommission(fromDate, toDate),
        getMyCommissionRule(),
      ]);
      setSummary(summaryData);
      setRule(ruleData);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("ops.commission.loadError"),
      );
    } finally {
      setLoading(false);
    }
  }, [fromDate, t, toDate]);

  useEffect(() => {
    void load();
  }, [load]);

  const item = summary?.items[0] ?? null;

  return (
    <AppShell>
      <div className="page">
        <header className="page-header">
          <div>
            <h1>{t("ops.commission.title")}</h1>
            <p>{t("ops.commission.subtitle")}</p>
          </div>
        </header>

        <section className="panel finance-filter">
          <div className="field">
            <label htmlFor="commission-from">
              {t("ops.commission.from")}
            </label>
            <input
              id="commission-from"
              type="date"
              value={fromDate}
              onChange={(event) => setFromDate(event.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="commission-to">{t("ops.commission.to")}</label>
            <input
              id="commission-to"
              type="date"
              value={toDate}
              onChange={(event) => setToDate(event.target.value)}
            />
          </div>
          <button className="button" type="button" onClick={() => load()}>
            {t("ops.commission.refresh")}
          </button>
        </section>

        {error ? <p className="error">{error}</p> : null}

        {rule ? (
          <section className="stats">
            <article className="stat">
              <div className="stat-label">{t("ops.commission.rule")}</div>
              <div className="stat-value">
                {rule.commission_percentage
                  ? `${rule.commission_percentage}%`
                  : "—"}
              </div>
              <div className="stat-note">
                {t("ops.commission.baseLine", {
                  base: t(
                    `ops.commission.base.${rule.commission_base}`,
                    undefined,
                    rule.commission_base,
                  ),
                })}
              </div>
            </article>
            <article className="stat">
              <div className="stat-label">
                {t("ops.commission.scheduleSales")}
              </div>
              <div className="stat-value">
                {item?.completed_appointments ?? 0} /{" "}
                {item?.completed_sales ?? 0}
              </div>
              <div className="stat-note">
                {t("ops.commission.completedInPeriod")}
              </div>
            </article>
            <article className="stat">
              <div className="stat-label">
                {t("ops.commission.servedRevenue")}
              </div>
              <div className="stat-value">
                {formatPrice(item?.gross_revenue ?? "0.00")}
              </div>
              <div className="stat-note">
                {t("ops.commission.servedRevenueNote")}
              </div>
            </article>
            <article className="stat">
              <div className="stat-label">
                {t("ops.commission.commission")}
              </div>
              <div className="stat-value">
                {formatPrice(summary?.total ?? "0.00")}
              </div>
              <div className="stat-note">
                {t("ops.commission.commissionNote")}
              </div>
            </article>
          </section>
        ) : null}

        <section className="panel section-gap">
          <div className="panel-title">
            <h2>{t("ops.commission.detailsTitle")}</h2>
            <span className="muted-small">
              {fromDate} → {toDate}
            </span>
          </div>
          {loading ? (
            <p className="table-empty">{t("common.loading")}</p>
          ) : !item ? (
            <p className="table-empty">{t("ops.commission.empty")}</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t("ops.commission.colProfessional")}</th>
                    <th>{t("ops.commission.colScheduleSales")}</th>
                    <th>{t("ops.commission.colGrossRevenue")}</th>
                    <th>{t("ops.commission.colCommission")}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <strong>{item.collaborator_name}</strong>
                    </td>
                    <td>
                      {item.completed_appointments} / {item.completed_sales}
                    </td>
                    <td className="price-cell">
                      {formatPrice(item.gross_revenue)}
                    </td>
                    <td className="price-cell price-strong">
                      {formatPrice(item.commission_amount)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </section>

        <p className="muted-small section-gap">
          {t("ops.commission.footnote")}
        </p>
      </div>
    </AppShell>
  );
}

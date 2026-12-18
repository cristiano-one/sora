"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import { AppShell } from "@/components/app-shell";
import { useI18n } from "@/components/i18n-provider";
import {
  ApiError,
  createTitheDelivery,
  deleteTitheDelivery,
  getMe,
  getTitheSummary,
  type Me,
  type TitheSummary,
} from "@/lib/api";
import { formatDateOnly, todayInTenant } from "@/lib/agenda";
import { formatPrice } from "@/lib/public";

export default function TithePage() {
  const { t } = useI18n();
  const tRef = useRef(t);
  const today = todayInTenant();
  const [fromDate, setFromDate] = useState(`${today.slice(0, 7)}-01`);
  const [toDate, setToDate] = useState(today);
  const [me, setMe] = useState<Me | null>(null);
  const [summary, setSummary] = useState<TitheSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [titheAmount, setTitheAmount] = useState("0.00");
  const [offeringAmount, setOfferingAmount] = useState("0.00");
  const [competence, setCompetence] = useState(today);
  const [note, setNote] = useState("");

  useEffect(() => {
    tRef.current = t;
  }, [t]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getTitheSummary(fromDate, toDate);
      setSummary(data);
      setTitheAmount(data.pending_tithe);
      setOfferingAmount(data.pending_offering);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : tRef.current("finance.tithe.loadError"),
      );
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate]);

  useEffect(() => {
    let active = true;
    getMe()
      .then((data) => {
        if (active) setMe(data);
      })
      .catch(() => {
        if (active) {
          setError(tRef.current("finance.tithe.sessionExpired"));
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (me?.role === "OWNER") void load();
    else if (me) setLoading(false);
  }, [load, me]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      await createTitheDelivery({
        competence_date: competence,
        tithe_amount: titheAmount,
        offering_amount: offeringAmount,
        note: note.trim() || null,
      });
      setNote("");
      await load();
      setNotice(t("finance.tithe.deliveryRecorded"));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("finance.tithe.saveError"),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (!window.confirm(t("finance.tithe.confirmDelete"))) return;
    setError(null);
    try {
      await deleteTitheDelivery(id);
      await load();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("finance.tithe.deleteError"),
      );
    }
  }

  const dre = summary?.dre;
  const isOwner = me?.role === "OWNER";

  return (
    <AppShell>
      <div className="page">
        <header className="page-header">
          <div>
            <h1>{t("finance.tithe.title")}</h1>
            <p>{t("finance.tithe.subtitle")}</p>
          </div>
        </header>

        <section className="panel finance-filter">
          <div className="field">
            <label htmlFor="tithe-from">{t("finance.tithe.from")}</label>
            <input
              id="tithe-from"
              type="date"
              value={fromDate}
              onChange={(event) => setFromDate(event.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="tithe-to">{t("finance.tithe.to")}</label>
            <input
              id="tithe-to"
              type="date"
              value={toDate}
              onChange={(event) => setToDate(event.target.value)}
            />
          </div>
          <button className="button" type="button" onClick={() => load()}>
            {t("finance.tithe.refresh")}
          </button>
        </section>

        {error ? <p className="error">{error}</p> : null}
        {notice ? <p className="public-notice">{notice}</p> : null}

        {me && !isOwner ? (
          <p className="error">{t("finance.tithe.restricted")}</p>
        ) : loading ? (
          <p className="table-empty">{t("finance.tithe.loading")}</p>
        ) : dre && !dre.tithe_enabled ? (
          <section className="panel">
            <h2>{t("finance.tithe.disabledTitle")}</h2>
            <p className="subtitle">
              {t("finance.tithe.disabledDescription")}
            </p>
            <Link
              className="button button-ghost button-small"
              href="/configuracoes"
            >
              {t("finance.tithe.openSettings")}
            </Link>
          </section>
        ) : dre && summary ? (
          <>
            <section className="stats">
              <article className="stat">
                <div className="stat-label">
                  {t("finance.tithe.netProfit")}
                </div>
                <div className="stat-value">
                  {formatPrice(dre.net_profit)}
                </div>
                <div className="stat-note">
                  {t("finance.tithe.titheBaseNote", {
                    percentage: dre.tithe_percentage,
                  })}
                </div>
              </article>
              <article className="stat">
                <div className="stat-label">
                  {t("finance.tithe.titheProvision")}
                </div>
                <div className="stat-value">
                  {formatPrice(dre.tithe_amount)}
                </div>
                <div className="stat-note">
                  {t("finance.tithe.delivered", {
                    amount:
                      formatPrice(summary.delivered_tithe) ?? "",
                  })}
                </div>
              </article>
              <article className="stat">
                <div className="stat-label">
                  {t("finance.tithe.offeringProvision")}
                </div>
                <div className="stat-value">
                  {formatPrice(dre.offering_amount)}
                </div>
                <div className="stat-note">
                  {t("finance.tithe.delivered", {
                    amount:
                      formatPrice(summary.delivered_offering) ?? "",
                  })}
                </div>
              </article>
              <article className="stat">
                <div className="stat-label">
                  {t("finance.tithe.pending")}
                </div>
                <div className="stat-value">
                  {formatPrice(summary.pending_tithe)} +{" "}
                  {formatPrice(summary.pending_offering)}
                </div>
                <div className="stat-note">
                  {t("finance.tithe.pendingNote")}
                </div>
              </article>
            </section>

            <div className="admin-grid section-gap">
              <section className="panel">
                <div className="panel-title">
                  <h2>{t("finance.tithe.deliveries")}</h2>
                  <span className="muted-small">
                    {summary.deliveries.length}
                  </span>
                </div>
                {summary.deliveries.length === 0 ? (
                  <p className="table-empty">
                    {t("finance.tithe.noDeliveries")}
                  </p>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>{t("finance.tithe.colCompetence")}</th>
                          <th>{t("finance.tithe.colTithe")}</th>
                          <th>{t("finance.tithe.colOffering")}</th>
                          <th>{t("finance.tithe.colNote")}</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {summary.deliveries.map((delivery) => (
                          <tr key={delivery.id}>
                            <td>
                              {formatDateOnly(delivery.competence_date)}
                            </td>
                            <td className="price-cell">
                              {formatPrice(delivery.tithe_amount)}
                            </td>
                            <td className="price-cell">
                              {formatPrice(delivery.offering_amount)}
                            </td>
                            <td>{delivery.note ?? "—"}</td>
                            <td>
                              <button
                                className="button button-ghost button-small button-danger"
                                type="button"
                                onClick={() => handleDelete(delivery.id)}
                              >
                                {t("finance.tithe.delete")}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="panel">
                <div className="panel-title">
                  <h2>{t("finance.tithe.registerTitle")}</h2>
                </div>
                <form onSubmit={handleSubmit}>
                  <div className="field">
                    <label htmlFor="tithe-competence">
                      {t("finance.tithe.competence")}
                    </label>
                    <input
                      id="tithe-competence"
                      type="date"
                      value={competence}
                      onChange={(event) =>
                        setCompetence(event.target.value)
                      }
                      required
                    />
                  </div>
                  <div className="form-grid">
                    <div className="field">
                      <label htmlFor="tithe-value">
                        {t("finance.tithe.titheValue")}
                      </label>
                      <input
                        id="tithe-value"
                        inputMode="decimal"
                        value={titheAmount}
                        onChange={(event) =>
                          setTitheAmount(event.target.value)
                        }
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="offering-value">
                        {t("finance.tithe.offeringValue")}
                      </label>
                      <input
                        id="offering-value"
                        inputMode="decimal"
                        value={offeringAmount}
                        onChange={(event) =>
                          setOfferingAmount(event.target.value)
                        }
                      />
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor="tithe-note">
                      {t("finance.tithe.note")}
                    </label>
                    <input
                      id="tithe-note"
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                      maxLength={2000}
                    />
                  </div>
                  <button className="button" type="submit" disabled={saving}>
                    {saving
                      ? t("finance.tithe.registering")
                      : t("finance.tithe.register")}
                  </button>
                </form>
              </section>
            </div>
          </>
        ) : null}
      </div>
    </AppShell>
  );
}

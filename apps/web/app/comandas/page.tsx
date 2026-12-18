"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { AppShell } from "@/components/app-shell";
import { useI18n } from "@/components/i18n-provider";
import {
  ApiError,
  cancelSaleInvoice,
  getMe,
  getSaleInvoice,
  issueSaleInvoice,
  listSales,
  type FiscalInvoice,
  type Me,
  type Sale,
} from "@/lib/api";
import { formatIsoDate, todayInTenant } from "@/lib/agenda";
import { sumMoney } from "@/lib/finance";
import { formatPrice } from "@/lib/public";

export default function SalesHistoryPage() {
  const { t } = useI18n();
  const today = todayInTenant();
  const [me, setMe] = useState<Me | null>(null);
  const [fromDate, setFromDate] = useState(`${today.slice(0, 7)}-01`);
  const [toDate, setToDate] = useState(today);
  const [sales, setSales] = useState<Sale[]>([]);
  const [invoices, setInvoices] = useState<Record<string, FiscalInvoice>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listSales(fromDate, toDate);
      setSales(data);
      const paid = data.filter((sale) => sale.status === "PAID");
      const results = await Promise.allSettled(
        paid.map(async (sale) => ({
          saleId: sale.id,
          invoice: await getSaleInvoice(sale.id),
        })),
      );
      const map: Record<string, FiscalInvoice> = {};
      for (const result of results) {
        if (result.status === "fulfilled") {
          map[result.value.saleId] = result.value.invoice;
        }
      }
      setInvoices(map);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : t("ops.sales.loadError"),
      );
    } finally {
      setLoading(false);
    }
  }, [fromDate, t, toDate]);

  useEffect(() => {
    let active = true;
    getMe()
      .then((data) => {
        if (active) setMe(data);
      })
      .catch(() => {
        if (active) setError(t("ops.sales.sessionExpired"));
      });
    return () => {
      active = false;
    };
  }, [t]);

  useEffect(() => {
    if (me?.role === "OWNER" || me?.role === "ADMIN") void load();
    else if (me) setLoading(false);
  }, [load, me]);

  async function handleIssue(sale: Sale) {
    setBusyId(sale.id);
    setError(null);
    setNotice(null);
    try {
      const invoice = await issueSaleInvoice(sale.id);
      setInvoices((current) => ({ ...current, [sale.id]: invoice }));
      setNotice(t("ops.sales.invoiceIssued", { number: invoice.number }));
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : t("ops.sales.issueError"),
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleCancel(sale: Sale) {
    if (!window.confirm(t("ops.sales.cancelInvoiceConfirm"))) return;
    setBusyId(sale.id);
    setError(null);
    setNotice(null);
    try {
      const invoice = await cancelSaleInvoice(sale.id);
      setInvoices((current) => ({ ...current, [sale.id]: invoice }));
      setNotice(t("ops.sales.invoiceCancelled", { number: invoice.number }));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("ops.sales.cancelInvoiceError"),
      );
    } finally {
      setBusyId(null);
    }
  }

  const isManager = me?.role === "OWNER" || me?.role === "ADMIN";
  const paidTotal = sumMoney(
    sales
      .filter((sale) => sale.status === "PAID")
      .map((sale) => sale.total),
  );

  return (
    <AppShell>
      <div className="page">
        <header className="page-header">
          <div>
            <h1>{t("ops.sales.title")}</h1>
            <p>{t("ops.sales.subtitle")}</p>
          </div>
          <Link className="button button-ghost button-small" href="/agenda">
            {t("ops.sales.openSchedule")}
          </Link>
        </header>

        <section className="panel finance-filter">
          <div className="field">
            <label htmlFor="sales-from">{t("ops.sales.from")}</label>
            <input
              id="sales-from"
              type="date"
              value={fromDate}
              onChange={(event) => setFromDate(event.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="sales-to">{t("ops.sales.to")}</label>
            <input
              id="sales-to"
              type="date"
              value={toDate}
              onChange={(event) => setToDate(event.target.value)}
            />
          </div>
          <button className="button" type="button" onClick={() => load()}>
            {t("ops.sales.refresh")}
          </button>
          <span className="pill pill-active">
            {t("ops.sales.paidTotal", {
              amount: formatPrice(paidTotal) ?? "",
            })}
          </span>
        </section>

        {error ? <p className="error">{error}</p> : null}
        {notice ? <p className="public-notice">{notice}</p> : null}

        {me && !isManager ? (
          <p className="error">{t("ops.sales.restricted")}</p>
        ) : (
          <section className="panel">
            <div className="panel-title">
              <h2>{t("ops.sales.periodTitle")}</h2>
              <span className="muted-small">{sales.length}</span>
            </div>
            {loading ? (
              <p className="table-empty">{t("common.loading")}</p>
            ) : sales.length === 0 ? (
              <p className="table-empty">{t("ops.sales.empty")}</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t("ops.sales.colDate")}</th>
                      <th>{t("ops.sales.colClient")}</th>
                      <th>{t("ops.sales.colProfessional")}</th>
                      <th>{t("ops.sales.colTotal")}</th>
                      <th>{t("ops.sales.colPayment")}</th>
                      <th>{t("ops.sales.colStatus")}</th>
                      <th>{t("ops.sales.colInvoice")}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {sales.map((sale) => {
                      const invoice = invoices[sale.id];
                      return (
                        <tr key={sale.id}>
                          <td>{formatIsoDate(sale.created_at)}</td>
                          <td>
                            <strong>{sale.client_name}</strong>
                            <div className="muted-small">
                              {t("ops.sales.itemsCount", {
                                count: sale.items.length,
                              })}
                            </div>
                          </td>
                          <td>{sale.collaborator_name ?? "—"}</td>
                          <td className="price-cell">
                            {formatPrice(sale.total)}
                          </td>
                          <td>
                            {sale.payment_method
                              ? t(
                                  `ops.sales.payment.${sale.payment_method}`,
                                  undefined,
                                  sale.payment_method,
                                )
                              : "—"}
                          </td>
                          <td>
                            <span
                              className={`pill ${
                                sale.status === "PAID"
                                  ? "pill-active"
                                  : sale.status === "OPEN"
                                    ? "pill-blocked"
                                    : ""
                              }`}
                            >
                              {t(
                                `ops.sales.status.${sale.status}`,
                                undefined,
                                sale.status,
                              )}
                            </span>
                          </td>
                          <td>
                            {invoice ? (
                              <>
                                <strong>{invoice.number}</strong>
                                <div className="muted-small">
                                  {t(
                                    `ops.sales.invoiceStatus.${invoice.status}`,
                                    undefined,
                                    invoice.status,
                                  )}
                                </div>
                              </>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td>
                            {sale.status === "PAID" ? (
                              invoice && invoice.status === "ISSUED" ? (
                                <button
                                  className="button button-ghost button-small button-danger"
                                  type="button"
                                  disabled={busyId === sale.id}
                                  onClick={() => handleCancel(sale)}
                                >
                                  {t("ops.sales.cancelInvoice")}
                                </button>
                              ) : !invoice ? (
                                <button
                                  className="button button-ghost button-small"
                                  type="button"
                                  disabled={busyId === sale.id}
                                  onClick={() => handleIssue(sale)}
                                >
                                  {busyId === sale.id
                                    ? t("ops.sales.issuing")
                                    : t("ops.sales.issueInvoice")}
                                </button>
                              ) : null
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>
    </AppShell>
  );
}

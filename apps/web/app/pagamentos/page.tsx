"use client";

import { useCallback, useEffect, useState } from "react";

import { AppShell } from "@/components/app-shell";
import { useI18n } from "@/components/i18n-provider";
import {
  ApiError,
  confirmAdminPayment,
  getAdminPayments,
  getMe,
  type AdminPayment,
  type Me,
} from "@/lib/api";
import { formatIsoDate, formatTime } from "@/lib/agenda";
import { formatPrice } from "@/lib/public";

export default function PaymentsPage() {
  const { t } = useI18n();
  const [me, setMe] = useState<Me | null>(null);
  const [payments, setPayments] = useState<AdminPayment[]>([]);
  const [filter, setFilter] = useState<"PENDING" | "ALL">("PENDING");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const status = filter === "PENDING" ? "PENDING" : undefined;
      setPayments(await getAdminPayments(status));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("ops.payments.loadError"),
      );
    } finally {
      setLoading(false);
    }
  }, [filter, t]);

  useEffect(() => {
    let active = true;
    getMe()
      .then((data) => {
        if (active) setMe(data);
      })
      .catch(() => {
        if (active) setError(t("ops.payments.sessionExpired"));
      });
    return () => {
      active = false;
    };
  }, [t]);

  useEffect(() => {
    if (!me) return;
    if (me.role === "COLLABORATOR") {
      setLoading(false);
      return;
    }
    void load();
  }, [load, me]);

  async function handleConfirm(payment: AdminPayment) {
    if (
      !window.confirm(
        t("ops.payments.confirmPix", {
          amount: formatPrice(payment.amount) ?? "",
          client: payment.client_name,
        }),
      )
    ) {
      return;
    }
    setBusyId(payment.id);
    setError(null);
    setNotice(null);
    try {
      await confirmAdminPayment(payment.id);
      await load();
      setNotice(t("ops.payments.confirmed"));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("ops.payments.confirmError"),
      );
    } finally {
      setBusyId(null);
    }
  }

  const isManager = me?.role === "OWNER" || me?.role === "ADMIN";

  return (
    <AppShell>
      <div className="page">
        <header className="page-header">
          <div>
            <h1>{t("ops.payments.title")}</h1>
            <p>{t("ops.payments.subtitle")}</p>
          </div>
          {isManager ? (
            <div className="page-actions">
              <button
                className={`button button-ghost button-small ${
                  filter === "PENDING" ? "button-active" : ""
                }`}
                type="button"
                onClick={() => setFilter("PENDING")}
              >
                {t("ops.payments.filterPending")}
              </button>
              <button
                className={`button button-ghost button-small ${
                  filter === "ALL" ? "button-active" : ""
                }`}
                type="button"
                onClick={() => setFilter("ALL")}
              >
                {t("ops.payments.filterAll")}
              </button>
            </div>
          ) : null}
        </header>

        {error ? <p className="error">{error}</p> : null}
        {notice ? <p className="public-notice">{notice}</p> : null}

        {me && !isManager ? (
          <p className="error">{t("ops.payments.restricted")}</p>
        ) : (
          <section className="panel">
            <div className="panel-title">
              <h2>{t("ops.payments.chargesTitle")}</h2>
              <span className="muted-small">{payments.length}</span>
            </div>
            {loading ? (
              <p className="table-empty">{t("common.loading")}</p>
            ) : payments.length === 0 ? (
              <p className="table-empty">
                {filter === "PENDING"
                  ? t("ops.payments.emptyPending")
                  : t("ops.payments.emptyAll")}
              </p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t("ops.payments.colClient")}</th>
                      <th>{t("ops.payments.colOrigin")}</th>
                      <th>{t("ops.payments.colAmount")}</th>
                      <th>{t("ops.payments.colStatus")}</th>
                      <th>{t("ops.payments.colCreated")}</th>
                      <th>{t("ops.payments.colExpiresPaid")}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {payments.map((payment) => (
                      <tr key={payment.id}>
                        <td>
                          <strong>{payment.client_name}</strong>
                          <div className="muted-small">
                            {payment.provider}
                          </div>
                        </td>
                        <td>
                          {payment.appointment_id
                            ? t("ops.payments.originAppointmentDeposit")
                            : payment.subscription_id
                              ? t("ops.payments.originSubscription")
                              : t("ops.payments.originCharge")}
                        </td>
                        <td className="price-cell">
                          {formatPrice(payment.amount)}
                        </td>
                        <td>
                          <span
                            className={`pill ${
                              payment.status === "PAID"
                                ? "pill-active"
                                : payment.status === "PENDING"
                                  ? "pill-blocked"
                                  : ""
                            }`}
                          >
                            {t(
                              `ops.payments.status.${payment.status}`,
                              undefined,
                              payment.status,
                            )}
                          </span>
                        </td>
                        <td>{formatIsoDate(payment.created_at)}</td>
                        <td>
                          {formatIsoDate(
                            payment.paid_at ?? payment.expires_at,
                          )}{" "}
                          {formatTime(payment.paid_at ?? payment.expires_at)}
                        </td>
                        <td>
                          {payment.status === "PENDING" ? (
                            <button
                              className="button button-small"
                              type="button"
                              disabled={busyId === payment.id}
                              onClick={() => handleConfirm(payment)}
                            >
                              {busyId === payment.id
                                ? t("ops.payments.confirming")
                                : t("ops.payments.confirmButton")}
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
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

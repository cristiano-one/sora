"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";

import { AppShell } from "@/components/app-shell";
import { useI18n } from "@/components/i18n-provider";
import {
  ApiError,
  createPayroll,
  deletePayroll,
  getFinancialAccounts,
  getMe,
  getPartnerStatement,
  getPartnerStatementCsv,
  getPartnerSummary,
  getUsers,
  updatePayroll,
  type EmploymentType,
  type FinancialAccount,
  type Me,
  type PartnerPayoutItem,
  type PartnerStatement,
  type PartnerSummaryItem,
  type UserSummary,
} from "@/lib/api";
import { formatDateOnly, todayInTenant } from "@/lib/agenda";
import {
  employmentTypeLabelKey,
  isPartnerEmploymentType,
  sumMoney,
} from "@/lib/finance";
import { formatPrice } from "@/lib/public";

type PartnerOption = {
  id: string;
  full_name: string;
  employment_type: EmploymentType;
};

export default function PartnerPayoutsPage() {
  const { t } = useI18n();
  const tRef = useRef(t);
  const today = todayInTenant();
  const [fromDate, setFromDate] = useState(`${today.slice(0, 7)}-01`);
  const [toDate, setToDate] = useState(today);
  const [me, setMe] = useState<Me | null>(null);
  const [summary, setSummary] = useState<PartnerSummaryItem[]>([]);
  const [selectedUserId, setSelectedUserId] = useState("");
  const [statement, setStatement] = useState<PartnerStatement | null>(null);
  const [statementReloadKey, setStatementReloadKey] = useState(0);
  const [statementLoading, setStatementLoading] = useState(false);
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [accounts, setAccounts] = useState<FinancialAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<PartnerPayoutItem | null>(null);

  const [userId, setUserId] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("0.00");
  const [competence, setCompetence] = useState(today);
  const [status, setStatus] = useState<"PENDING" | "PAID">("PENDING");
  const [cashDate, setCashDate] = useState(today);
  const [accountId, setAccountId] = useState("");

  const isOwner = me?.role === "OWNER";

  useEffect(() => {
    tRef.current = t;
  }, [t]);

  useEffect(() => {
    let active = true;
    getMe()
      .then((data) => {
        if (active) setMe(data);
      })
      .catch((err) => {
        if (!active) return;
        setLoading(false);
        setError(
          err instanceof ApiError
            ? err.message
            : tRef.current("finance.partnerPayouts.loadError"),
        );
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!me) return;
    if (me.role !== "OWNER") {
      setLoading(false);
      return;
    }
    let active = true;
    Promise.all([getUsers(), getFinancialAccounts()])
      .then(([userData, accountData]) => {
        if (!active) return;
        setUsers(userData.filter((item) => item.is_active));
        const activeAccounts = accountData.filter((item) => item.is_active);
        setAccounts(activeAccounts);
        setAccountId((current) => current || activeAccounts[0]?.id || "");
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof ApiError
            ? err.message
            : tRef.current("finance.partnerPayouts.loadError"),
        );
      });
    return () => {
      active = false;
    };
  }, [me]);

  const loadSummary = useCallback(async () => {
    if (me?.role !== "OWNER") return;
    setLoading(true);
    setError(null);
    try {
      const data = await getPartnerSummary(fromDate, toDate);
      setSummary(data);
      setSelectedUserId((current) => {
        if (current && data.some((item) => item.user_id === current)) {
          return current;
        }
        return data[0]?.user_id ?? "";
      });
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : tRef.current("finance.partnerPayouts.loadError"),
      );
    } finally {
      setLoading(false);
    }
  }, [fromDate, me, toDate]);

  useEffect(() => {
    if (me?.role === "OWNER") {
      void loadSummary();
    } else if (me) {
      setLoading(false);
    }
  }, [loadSummary, me]);

  useEffect(() => {
    if (me?.role !== "OWNER" || !selectedUserId) {
      setStatement(null);
      return;
    }
    let active = true;
    setStatementLoading(true);
    getPartnerStatement(selectedUserId, fromDate, toDate)
      .then((data) => {
        if (active) setStatement(data);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof ApiError
              ? err.message
              : tRef.current(
                  "finance.partnerPayouts.statementLoadError",
                ),
          );
        }
      })
      .finally(() => {
        if (active) setStatementLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fromDate, me, selectedUserId, statementReloadKey, toDate]);

  const partnerOptions = useMemo<PartnerOption[]>(() => {
    const map = new Map<string, PartnerOption>();
    for (const user of users) {
      if (
        user.is_active &&
        isPartnerEmploymentType(user.employment_type)
      ) {
        map.set(user.id, {
          id: user.id,
          full_name: user.full_name,
          employment_type: user.employment_type,
        });
      }
    }
    for (const item of summary) {
      if (
        isPartnerEmploymentType(item.employment_type) &&
        !map.has(item.user_id)
      ) {
        map.set(item.user_id, {
          id: item.user_id,
          full_name: item.full_name,
          employment_type: item.employment_type,
        });
      }
    }
    return Array.from(map.values());
  }, [summary, users]);

  const totalAccrued = useMemo(
    () => sumMoney(summary.map((item) => item.commission_accrued)),
    [summary],
  );
  const totalPaid = useMemo(
    () => sumMoney(summary.map((item) => item.payouts_paid)),
    [summary],
  );
  const totalPending = useMemo(
    () => sumMoney(summary.map((item) => item.payouts_pending)),
    [summary],
  );

  function commissionRuleText(item: {
    commission_percentage: string | null;
    commission_base: string;
  }): string {
    if (!item.commission_percentage) return "—";
    const base = t(
      `ops.team.base.${item.commission_base}`,
      undefined,
      item.commission_base,
    );
    return t("finance.partnerPayouts.commissionRule", {
      percent: item.commission_percentage,
      base,
    });
  }

  function resetForm() {
    setEditing(null);
    setUserId("");
    setDescription("");
    setAmount("0.00");
    setCompetence(today);
    setStatus("PENDING");
    setCashDate(today);
    setAccountId(accounts[0]?.id ?? "");
  }

  function startEdit(payout: PartnerPayoutItem) {
    setEditing(payout);
    setUserId(selectedUserId);
    setDescription(payout.description);
    setAmount(payout.amount);
    setCompetence(payout.competence_date);
    setStatus(payout.status);
    setCashDate(payout.cash_date ?? today);
    setAccountId("");
    setError(null);
    setNotice(null);
  }

  async function refreshAll() {
    await loadSummary();
    setStatementReloadKey((current) => current + 1);
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (!editing && !userId) {
      setError(t("finance.partnerPayouts.selectPartnerError"));
      return;
    }
    if (status === "PAID" && (!editing || editing.status === "PENDING")) {
      if (!cashDate) {
        setError(t("finance.partnerPayouts.paymentDateError"));
        return;
      }
      if (!accountId) {
        setError(t("finance.partnerPayouts.accountError"));
        return;
      }
    }
    setSaving(true);
    const targetUserId = editing ? selectedUserId : userId;
    try {
      if (editing) {
        await updatePayroll(editing.id, {
          kind: "PARTNER_PAYOUT",
          description: description.trim(),
          amount,
          competence_date: competence,
          status,
          cash_date: status === "PAID" ? cashDate : null,
          ...(accountId ? { account_id: accountId } : {}),
        });
      } else {
        await createPayroll({
          user_id: userId,
          kind: "PARTNER_PAYOUT",
          description: description.trim(),
          amount,
          competence_date: competence,
          status,
          cash_date: status === "PAID" ? cashDate : null,
          account_id: status === "PAID" ? accountId : null,
        });
      }
      resetForm();
      await loadSummary();
      setSelectedUserId(targetUserId);
      setStatementReloadKey((current) => current + 1);
      setNotice(t("finance.partnerPayouts.savedNotice"));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("finance.partnerPayouts.saveError"),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(payout: PartnerPayoutItem) {
    if (
      !window.confirm(
        t("finance.partnerPayouts.confirmDelete", {
          description: payout.description,
        }),
      )
    ) {
      return;
    }
    setError(null);
    setNotice(null);
    try {
      await deletePayroll(payout.id);
      if (editing?.id === payout.id) resetForm();
      await refreshAll();
      setNotice(t("finance.partnerPayouts.deletedNotice"));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("finance.partnerPayouts.deleteError"),
      );
    }
  }

  async function handleDownloadCsv() {
    if (!selectedUserId) return;
    setError(null);
    try {
      const csv = await getPartnerStatementCsv(
        selectedUserId,
        fromDate,
        toDate,
      );
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `sora-repasse-${selectedUserId}-${fromDate}-${toDate}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("finance.partnerPayouts.exportError"),
      );
    }
  }

  function statusLabel(value: "PENDING" | "PAID"): string {
    return value === "PAID"
      ? t("finance.partnerPayouts.statusPaid")
      : t("finance.partnerPayouts.statusPending");
  }

  return (
    <AppShell>
      <div className="page">
        <header className="page-header">
          <div>
            <h1>{t("finance.partnerPayouts.title")}</h1>
            <p>{t("finance.partnerPayouts.subtitle")}</p>
          </div>
        </header>

        {error ? <p className="error">{error}</p> : null}
        {notice ? <p className="public-notice">{notice}</p> : null}

        {!me ? (
          <p className="table-empty">{t("finance.partnerPayouts.loading")}</p>
        ) : !isOwner ? (
          <p className="error">
            {t("finance.partnerPayouts.restricted")}
          </p>
        ) : (
          <>
            <section className="panel finance-filter">
              <div className="field">
                <label htmlFor="partner-payouts-from">
                  {t("finance.partnerPayouts.from")}
                </label>
                <input
                  id="partner-payouts-from"
                  type="date"
                  value={fromDate}
                  onChange={(event) => setFromDate(event.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="partner-payouts-to">
                  {t("finance.partnerPayouts.to")}
                </label>
                <input
                  id="partner-payouts-to"
                  type="date"
                  value={toDate}
                  onChange={(event) => setToDate(event.target.value)}
                />
              </div>
              <button
                className="button"
                type="button"
                onClick={() => void refreshAll()}
              >
                {t("finance.partnerPayouts.refresh")}
              </button>
              <span className="pill pill-active">
                {t("finance.partnerPayouts.accruedPill", {
                  amount: formatPrice(totalAccrued) ?? "",
                })}
              </span>
              <span className="pill">
                {t("finance.partnerPayouts.paidPill", {
                  amount: formatPrice(totalPaid) ?? "",
                })}
              </span>
              <span className="pill">
                {t("finance.partnerPayouts.pendingPill", {
                  amount: formatPrice(totalPending) ?? "",
                })}
              </span>
            </section>

            <section className="panel section-gap">
              <div className="panel-title">
                <h2>{t("finance.partnerPayouts.summaryTitle")}</h2>
                <span className="muted-small">
                  {t("finance.partnerPayouts.summaryCount", {
                    count: summary.length,
                  })}
                </span>
              </div>
              {loading ? (
                <p className="table-empty">
                  {t("finance.partnerPayouts.loading")}
                </p>
              ) : summary.length === 0 ? (
                <p className="table-empty">
                  {t("finance.partnerPayouts.empty")}
                </p>
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>
                          {t("finance.partnerPayouts.colProfessional")}
                        </th>
                        <th>
                          {t("finance.partnerPayouts.colEmployment")}
                        </th>
                        <th>
                          {t("finance.partnerPayouts.colCommission")}
                        </th>
                        <th>
                          {t("finance.partnerPayouts.colAppointments")}
                        </th>
                        <th>{t("finance.partnerPayouts.colSales")}</th>
                        <th>
                          {t("finance.partnerPayouts.colGrossRevenue")}
                        </th>
                        <th>
                          {t(
                            "finance.partnerPayouts.colCommissionAccrued",
                          )}
                        </th>
                        <th>{t("finance.partnerPayouts.colPaid")}</th>
                        <th>{t("finance.partnerPayouts.colPending")}</th>
                        <th>{t("finance.partnerPayouts.colBalance")}</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {summary.map((item) => (
                        <tr key={item.user_id}>
                          <td>
                            <strong>{item.full_name}</strong>
                          </td>
                          <td>
                            {t(
                              employmentTypeLabelKey(
                                item.employment_type,
                              ),
                              undefined,
                              item.employment_type,
                            )}
                          </td>
                          <td>{commissionRuleText(item)}</td>
                          <td>{item.completed_appointments}</td>
                          <td>{item.completed_sales}</td>
                          <td className="price-cell">
                            {formatPrice(item.gross_revenue)}
                          </td>
                          <td className="price-cell">
                            {formatPrice(item.commission_accrued)}
                          </td>
                          <td className="price-cell">
                            {formatPrice(item.payouts_paid)}
                          </td>
                          <td className="price-cell">
                            {formatPrice(item.payouts_pending)}
                          </td>
                          <td className="price-cell price-strong">
                            {formatPrice(item.balance)}
                          </td>
                          <td>
                            <button
                              className={`button button-small ${
                                selectedUserId === item.user_id
                                  ? "button-active"
                                  : "button-ghost"
                              }`}
                              type="button"
                              aria-pressed={
                                selectedUserId === item.user_id
                              }
                              onClick={() => {
                                setSelectedUserId(item.user_id);
                                setError(null);
                                setNotice(null);
                              }}
                            >
                              {t(
                                "finance.partnerPayouts.viewStatement",
                              )}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {statementLoading ? (
              <p className="table-empty">
                {t("finance.partnerPayouts.statementLoading")}
              </p>
            ) : statement ? (
              <section className="stats">
                <article className="stat">
                  <div className="stat-label">
                    {t("finance.partnerPayouts.appointmentsSales")}
                  </div>
                  <div className="stat-value">
                    {statement.completed_appointments} /{" "}
                    {statement.completed_sales}
                  </div>
                </article>
                <article className="stat">
                  <div className="stat-label">
                    {t("finance.partnerPayouts.grossRevenue")}
                  </div>
                  <div className="stat-value">
                    {formatPrice(statement.gross_revenue)}
                  </div>
                </article>
                <article className="stat">
                  <div className="stat-label">
                    {t("finance.partnerPayouts.commissionAccrued")}
                  </div>
                  <div className="stat-value">
                    {formatPrice(statement.commission_accrued)}
                  </div>
                </article>
                <article className="stat">
                  <div className="stat-label">
                    {t("finance.partnerPayouts.paidTotal")}
                  </div>
                  <div className="stat-value">
                    {formatPrice(statement.payouts_paid)}
                  </div>
                </article>
                <article className="stat">
                  <div className="stat-label">
                    {t("finance.partnerPayouts.pendingTotal")}
                  </div>
                  <div className="stat-value">
                    {formatPrice(statement.payouts_pending)}
                  </div>
                </article>
                <article className="stat">
                  <div className="stat-label">
                    {t("finance.partnerPayouts.balance")}
                  </div>
                  <div className="stat-value">
                    {formatPrice(statement.balance)}
                  </div>
                </article>
              </section>
            ) : null}

            <div className="admin-grid section-gap">
              <section className="panel">
                <div className="panel-title">
                  <h2>
                    {statement
                      ? t("finance.partnerPayouts.statementTitle", {
                          name: statement.partner.full_name,
                        })
                      : t(
                          "finance.partnerPayouts.statementHeading",
                        )}
                  </h2>
                  <div className="row-actions">
                    {statement ? (
                      <span className="muted-small">
                        {t("finance.partnerPayouts.payoutsCount", {
                          count: statement.payouts.length,
                        })}
                      </span>
                    ) : null}
                    {selectedUserId ? (
                      <button
                        className="button button-ghost button-small"
                        type="button"
                        onClick={() => void handleDownloadCsv()}
                      >
                        {t("finance.partnerPayouts.downloadCsv")}
                      </button>
                    ) : null}
                  </div>
                </div>
                {!selectedUserId ? (
                  <p className="table-empty">
                    {t("finance.partnerPayouts.statementEmpty")}
                  </p>
                ) : statementLoading ? (
                  <p className="table-empty">
                    {t("finance.partnerPayouts.statementLoading")}
                  </p>
                ) : !statement ? (
                  <p className="table-empty">
                    {t("finance.partnerPayouts.statementEmpty")}
                  </p>
                ) : (
                  <>
                    <p className="muted-small">
                      {t(
                        employmentTypeLabelKey(
                          statement.partner.employment_type,
                        ),
                        undefined,
                        statement.partner.employment_type,
                      )}
                      {" · "}
                      {commissionRuleText(statement.partner)}
                    </p>
                    {statement.payouts.length === 0 ? (
                      <p className="table-empty">
                        {t("finance.partnerPayouts.payoutsEmpty")}
                      </p>
                    ) : (
                      <div className="table-wrap">
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>
                                {t(
                                  "finance.partnerPayouts.colDescription",
                                )}
                              </th>
                              <th>
                                {t("finance.partnerPayouts.colAmount")}
                              </th>
                              <th>
                                {t(
                                  "finance.partnerPayouts.colCompetence",
                                )}
                              </th>
                              <th>
                                {t("finance.partnerPayouts.colStatus")}
                              </th>
                              <th>
                                {t(
                                  "finance.partnerPayouts.colCashDate",
                                )}
                              </th>
                              <th />
                            </tr>
                          </thead>
                          <tbody>
                            {statement.payouts.map((payout) => (
                              <tr key={payout.id}>
                                <td>
                                  <strong>{payout.description}</strong>
                                </td>
                                <td className="price-cell">
                                  {formatPrice(payout.amount)}
                                </td>
                                <td>
                                  {formatDateOnly(
                                    payout.competence_date,
                                  )}
                                </td>
                                <td>
                                  <span
                                    className={`pill ${
                                      payout.status === "PAID"
                                        ? "pill-active"
                                        : "pill-blocked"
                                    }`}
                                  >
                                    {statusLabel(payout.status)}
                                  </span>
                                </td>
                                <td>
                                  {payout.cash_date
                                    ? formatDateOnly(payout.cash_date)
                                    : "—"}
                                </td>
                                <td>
                                  <div className="row-actions">
                                    <button
                                      className="button button-ghost button-small"
                                      type="button"
                                      onClick={() => startEdit(payout)}
                                    >
                                      {t(
                                        "finance.partnerPayouts.edit",
                                      )}
                                    </button>
                                    <button
                                      className="button button-ghost button-small button-danger"
                                      type="button"
                                      onClick={() =>
                                        void handleDelete(payout)
                                      }
                                    >
                                      {t(
                                        "finance.partnerPayouts.delete",
                                      )}
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}
              </section>

              <section className="panel">
                <div className="panel-title">
                  <h2>
                    {editing
                      ? t("finance.partnerPayouts.editTitle")
                      : t("finance.partnerPayouts.newTitle")}
                  </h2>
                  {editing ? (
                    <button
                      className="button button-ghost button-small"
                      type="button"
                      onClick={resetForm}
                    >
                      {t("finance.partnerPayouts.cancelEdit")}
                    </button>
                  ) : null}
                </div>
                <form onSubmit={handleSave}>
                  <div className="field">
                    <label htmlFor="partner-payout-user">
                      {t("finance.partnerPayouts.professional")}
                    </label>
                    <select
                      id="partner-payout-user"
                      value={userId}
                      onChange={(event) =>
                        setUserId(event.target.value)
                      }
                      disabled={Boolean(editing)}
                      required={!editing}
                    >
                      <option value="">
                        {t("finance.partnerPayouts.select")}
                      </option>
                      {partnerOptions.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.full_name} ·{" "}
                          {t(
                            employmentTypeLabelKey(
                              option.employment_type,
                            ),
                            undefined,
                            option.employment_type,
                          )}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="partner-payout-description">
                      {t("finance.partnerPayouts.description")}
                    </label>
                    <input
                      id="partner-payout-description"
                      value={description}
                      onChange={(event) =>
                        setDescription(event.target.value)
                      }
                      required
                      maxLength={2000}
                    />
                  </div>
                  <div className="form-grid">
                    <div className="field">
                      <label htmlFor="partner-payout-amount">
                        {t("finance.partnerPayouts.amount")}
                      </label>
                      <input
                        id="partner-payout-amount"
                        inputMode="decimal"
                        value={amount}
                        onChange={(event) =>
                          setAmount(event.target.value)
                        }
                        required
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="partner-payout-competence">
                        {t("finance.partnerPayouts.competence")}
                      </label>
                      <input
                        id="partner-payout-competence"
                        type="date"
                        value={competence}
                        onChange={(event) =>
                          setCompetence(event.target.value)
                        }
                        required
                      />
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor="partner-payout-status">
                      {t("finance.partnerPayouts.status")}
                    </label>
                    <select
                      id="partner-payout-status"
                      value={status}
                      onChange={(event) =>
                        setStatus(
                          event.target.value as "PENDING" | "PAID",
                        )
                      }
                    >
                      <option value="PENDING">
                        {t(
                          "finance.partnerPayouts.statusPlanned",
                        )}
                      </option>
                      <option value="PAID">
                        {t(
                          "finance.partnerPayouts.statusPaidOption",
                        )}
                      </option>
                    </select>
                  </div>
                  {status === "PAID" ? (
                    <div className="form-grid">
                      <div className="field">
                        <label htmlFor="partner-payout-cash">
                          {t(
                            "finance.partnerPayouts.cashDate",
                          )}
                        </label>
                        <input
                          id="partner-payout-cash"
                          type="date"
                          value={cashDate}
                          onChange={(event) =>
                            setCashDate(event.target.value)
                          }
                          required
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="partner-payout-account">
                          {t("finance.partnerPayouts.account")}
                        </label>
                        <select
                          id="partner-payout-account"
                          value={accountId}
                          onChange={(event) =>
                            setAccountId(event.target.value)
                          }
                          required={
                            !editing || editing.status === "PENDING"
                          }
                        >
                          <option value="">
                            {editing?.status === "PAID"
                              ? t(
                                  "finance.partnerPayouts.keepAccount",
                                )
                              : t(
                                  "finance.partnerPayouts.select",
                                )}
                          </option>
                          {accounts.map((account) => (
                            <option
                              key={account.id}
                              value={account.id}
                            >
                              {account.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  ) : null}
                  <button
                    className="button"
                    type="submit"
                    disabled={saving}
                  >
                    {saving
                      ? t("finance.partnerPayouts.saving")
                      : editing
                        ? t("finance.partnerPayouts.saveChanges")
                        : t("finance.partnerPayouts.create")}
                  </button>
                  <p className="muted-small">
                    {t("finance.partnerPayouts.paidNote")}
                  </p>
                </form>
              </section>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}

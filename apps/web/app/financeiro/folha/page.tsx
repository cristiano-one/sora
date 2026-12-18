"use client";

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
  createPayroll,
  deletePayroll,
  getFinancialAccounts,
  getMe,
  getPayroll,
  getUsers,
  updatePayroll,
  type FinancialAccount,
  type Me,
  type PayrollEntry,
  type PayrollKind,
  type UserSummary,
} from "@/lib/api";
import { formatDateOnly, todayInTenant } from "@/lib/agenda";
import { sumMoney } from "@/lib/finance";
import { formatPrice } from "@/lib/public";

const KIND_LABEL_KEY: Record<PayrollKind, string> = {
  SALARY: "finance.payroll.kind.SALARY",
  ADVANCE: "finance.payroll.kind.ADVANCE",
  PRO_LABORE: "finance.payroll.kind.PRO_LABORE",
  COMMISSION_PAYOUT: "finance.payroll.kind.COMMISSION_PAYOUT",
  PARTNER_PAYOUT: "finance.payroll.kind.PARTNER_PAYOUT",
};

const PAYROLL_KIND_OPTIONS: PayrollKind[] = [
  "SALARY",
  "ADVANCE",
  "PRO_LABORE",
  "COMMISSION_PAYOUT",
];

export default function PayrollPage() {
  const { t } = useI18n();
  const tRef = useRef(t);
  const today = todayInTenant();
  const [fromDate, setFromDate] = useState(`${today.slice(0, 7)}-01`);
  const [toDate, setToDate] = useState(today);
  const [me, setMe] = useState<Me | null>(null);
  const [entries, setEntries] = useState<PayrollEntry[]>([]);
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [accounts, setAccounts] = useState<FinancialAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<PayrollEntry | null>(null);

  const [userId, setUserId] = useState("");
  const [kind, setKind] = useState<PayrollKind>("SALARY");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("0.00");
  const [competence, setCompetence] = useState(today);
  const [status, setStatus] = useState<"PENDING" | "PAID">("PENDING");
  const [cashDate, setCashDate] = useState(today);
  const [accountId, setAccountId] = useState("");

  useEffect(() => {
    tRef.current = t;
  }, [t]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setEntries(await getPayroll(fromDate, toDate, "PAYROLL"));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : tRef.current("finance.payroll.loadError"),
      );
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate]);

  useEffect(() => {
    let active = true;
    Promise.all([
      getMe(),
      getUsers(),
      getFinancialAccounts(),
      getPayroll(fromDate, toDate, "PAYROLL"),
    ])
      .then(([user, userData, accountData, payrollData]) => {
        if (!active) return;
        setMe(user);
        setUsers(userData.filter((item) => item.is_active));
        setAccounts(accountData.filter((item) => item.is_active));
        setEntries(payrollData);
        setAccountId(accountData[0]?.id ?? "");
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof ApiError
              ? err.message
              : tRef.current("finance.payroll.loadError"),
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fromDate, toDate]);

  function resetForm() {
    setEditing(null);
    setUserId("");
    setKind("SALARY");
    setDescription("");
    setAmount("0.00");
    setCompetence(today);
    setStatus("PENDING");
    setCashDate(today);
    setAccountId(accounts[0]?.id ?? "");
  }

  function startEdit(entry: PayrollEntry) {
    setEditing(entry);
    setUserId(entry.user_id);
    setKind(entry.kind);
    setDescription(entry.description);
    setAmount(entry.amount);
    setCompetence(entry.competence_date);
    setStatus(entry.status);
    setCashDate(entry.cash_date ?? today);
    setAccountId("");
    setError(null);
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (!editing && !userId) {
      setError(t("finance.payroll.selectProfessionalError"));
      return;
    }
    if (status === "PAID" && (!editing || editing.status === "PENDING")) {
      if (!cashDate) {
        setError(t("finance.payroll.paymentDateError"));
        return;
      }
      if (!accountId) {
        setError(t("finance.payroll.accountError"));
        return;
      }
    }
    setSaving(true);
    try {
      if (editing) {
        await updatePayroll(editing.id, {
          kind,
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
          kind,
          description: description.trim(),
          amount,
          competence_date: competence,
          status,
          cash_date: status === "PAID" ? cashDate : null,
          account_id: status === "PAID" ? accountId : null,
        });
      }
      resetForm();
      await load();
      setNotice(t("finance.payroll.savedNotice"));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("finance.payroll.saveError"),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(entry: PayrollEntry) {
    if (
      !window.confirm(
        t("finance.payroll.confirmDelete", {
          description: entry.description,
        }),
      )
    ) {
      return;
    }
    setError(null);
    try {
      await deletePayroll(entry.id);
      if (editing?.id === entry.id) resetForm();
      await load();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("finance.payroll.deleteError"),
      );
    }
  }

  const isOwner = me?.role === "OWNER";
  const paidTotal = sumMoney(
    entries.filter((item) => item.status === "PAID").map((item) => item.amount),
  );
  const pendingTotal = sumMoney(
    entries
      .filter((item) => item.status === "PENDING")
      .map((item) => item.amount),
  );

  return (
    <AppShell>
      <div className="page">
        <header className="page-header">
          <div>
            <h1>{t("finance.payroll.title")}</h1>
            <p>{t("finance.payroll.subtitle")}</p>
          </div>
        </header>

        <section className="panel finance-filter">
          <div className="field">
            <label htmlFor="payroll-from">
              {t("finance.payroll.from")}
            </label>
            <input
              id="payroll-from"
              type="date"
              value={fromDate}
              onChange={(event) => setFromDate(event.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="payroll-to">
              {t("finance.payroll.to")}
            </label>
            <input
              id="payroll-to"
              type="date"
              value={toDate}
              onChange={(event) => setToDate(event.target.value)}
            />
          </div>
          <button className="button" type="button" onClick={() => load()}>
            {t("finance.payroll.refresh")}
          </button>
          <span className="pill pill-active">
            {t("finance.payroll.paidPill", {
              amount: formatPrice(paidTotal) ?? "",
            })}
          </span>
          <span className="pill">
            {t("finance.payroll.pendingPill", {
              amount: formatPrice(pendingTotal) ?? "",
            })}
          </span>
        </section>

        {error ? <p className="error">{error}</p> : null}
        {notice ? <p className="public-notice">{notice}</p> : null}

        {me && !isOwner ? (
          <p className="error">{t("finance.payroll.restricted")}</p>
        ) : (
          <div className="admin-grid">
            <section className="panel">
              <div className="panel-title">
                <h2>{t("finance.payroll.entriesTitle")}</h2>
                <span className="muted-small">{entries.length}</span>
              </div>
              {loading ? (
                <p className="table-empty">
                  {t("finance.payroll.loading")}
                </p>
              ) : entries.length === 0 ? (
                <p className="table-empty">
                  {t("finance.payroll.empty")}
                </p>
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>{t("finance.payroll.colProfessional")}</th>
                        <th>{t("finance.payroll.colKind")}</th>
                        <th>{t("finance.payroll.colDescription")}</th>
                        <th>{t("finance.payroll.colCompetence")}</th>
                        <th>{t("finance.payroll.colAmount")}</th>
                        <th>{t("finance.payroll.colStatus")}</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {entries.map((entry) => (
                        <tr key={entry.id}>
                          <td>
                            <strong>{entry.user_name}</strong>
                          </td>
                          <td>{t(KIND_LABEL_KEY[entry.kind])}</td>
                          <td>{entry.description}</td>
                          <td>{formatDateOnly(entry.competence_date)}</td>
                          <td className="price-cell">
                            {formatPrice(entry.amount)}
                          </td>
                          <td>
                            <span
                              className={`pill ${
                                entry.status === "PAID"
                                  ? "pill-active"
                                  : "pill-blocked"
                              }`}
                            >
                              {entry.status === "PAID"
                                ? t("finance.payroll.statusPaid")
                                : t("finance.payroll.statusPending")}
                            </span>
                            {entry.status === "PAID" && entry.cash_date ? (
                              <div className="muted-small">
                                {formatDateOnly(entry.cash_date)}
                              </div>
                            ) : null}
                          </td>
                          <td>
                            <div className="row-actions">
                              <button
                                className="button button-ghost button-small"
                                type="button"
                                onClick={() => startEdit(entry)}
                              >
                                {t("finance.payroll.edit")}
                              </button>
                              <button
                                className="button button-ghost button-small button-danger"
                                type="button"
                                onClick={() => handleDelete(entry)}
                              >
                                {t("finance.payroll.delete")}
                              </button>
                            </div>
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
                <h2>
                  {editing
                    ? t("finance.payroll.editTitle")
                    : t("finance.payroll.newTitle")}
                </h2>
                {editing ? (
                  <button
                    className="button button-ghost button-small"
                    type="button"
                    onClick={resetForm}
                  >
                    {t("finance.payroll.cancelEdit")}
                  </button>
                ) : null}
              </div>
              <form onSubmit={handleSave}>
                <div className="field">
                  <label htmlFor="payroll-user">
                    {t("finance.payroll.professional")}
                  </label>
                  <select
                    id="payroll-user"
                    value={userId}
                    onChange={(event) => setUserId(event.target.value)}
                    disabled={Boolean(editing)}
                    required={!editing}
                  >
                    <option value="">
                      {t("finance.payroll.select")}
                    </option>
                    {users.map((user) => (
                      <option key={user.id} value={user.id}>
                        {user.full_name} ·{" "}
                        {t(`role.${user.role}`, undefined, user.role)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="payroll-kind">
                    {t("finance.payroll.kindField")}
                  </label>
                  <select
                    id="payroll-kind"
                    value={kind}
                    onChange={(event) =>
                      setKind(event.target.value as PayrollKind)
                    }
                  >
                    {PAYROLL_KIND_OPTIONS.map((value) => (
                      <option key={value} value={value}>
                        {t(KIND_LABEL_KEY[value])}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="payroll-description">
                    {t("finance.payroll.description")}
                  </label>
                  <input
                    id="payroll-description"
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    required
                    maxLength={2000}
                  />
                </div>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="payroll-amount">
                      {t("finance.payroll.amount")}
                    </label>
                    <input
                      id="payroll-amount"
                      inputMode="decimal"
                      value={amount}
                      onChange={(event) => setAmount(event.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="payroll-competence">
                      {t("finance.payroll.competence")}
                    </label>
                    <input
                      id="payroll-competence"
                      type="date"
                      value={competence}
                      onChange={(event) => setCompetence(event.target.value)}
                      required
                    />
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="payroll-status">
                    {t("finance.payroll.status")}
                  </label>
                  <select
                    id="payroll-status"
                    value={status}
                    onChange={(event) =>
                      setStatus(event.target.value as "PENDING" | "PAID")
                    }
                  >
                    <option value="PENDING">
                      {t("finance.payroll.statusPlanned")}
                    </option>
                    <option value="PAID">
                      {t("finance.payroll.statusPaidOption")}
                    </option>
                  </select>
                </div>
                {status === "PAID" ? (
                  <div className="form-grid">
                    <div className="field">
                      <label htmlFor="payroll-cash">
                        {t("finance.payroll.cashDate")}
                      </label>
                      <input
                        id="payroll-cash"
                        type="date"
                        value={cashDate}
                        onChange={(event) => setCashDate(event.target.value)}
                        required
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="payroll-account">
                        {t("finance.payroll.account")}
                      </label>
                      <select
                        id="payroll-account"
                        value={accountId}
                        onChange={(event) => setAccountId(event.target.value)}
                        required={
                          !editing || editing.status === "PENDING"
                        }
                      >
                        <option value="">
                          {editing?.status === "PAID"
                            ? t("finance.payroll.keepAccount")
                            : t("finance.payroll.select")}
                        </option>
                        {accounts.map((account) => (
                          <option key={account.id} value={account.id}>
                            {account.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                ) : null}
                <button className="button" type="submit" disabled={saving}>
                  {saving
                    ? t("finance.payroll.saving")
                    : editing
                      ? t("finance.payroll.saveChanges")
                      : t("finance.payroll.create")}
                </button>
                <p className="muted-small">
                  {t("finance.payroll.paidNote")}
                </p>
              </form>
            </section>
          </div>
        )}
      </div>
    </AppShell>
  );
}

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
  createFinancialAccount,
  createFinancialEntry,
  deleteFinancialAccount,
  deleteFinancialEntry,
  getAccountBalances,
  getCashFlow,
  getCommissions,
  getDre,
  getFinanceCsv,
  getFinancialAccountOptions,
  getFinancialAccounts,
  getFinancialEntries,
  getMe,
  getSales,
  updateFinancialAccount,
  updateFinancialEntry,
  type AccountBalance,
  type CashFlow,
  type CommissionSummary,
  type Dre,
  type FinancialAccount,
  type FinancialAccountOption,
  type FinancialCategory,
  type FinancialEntry,
  type FinancialEntryType,
  type Me,
  type SalesSummary,
} from "@/lib/api";
import { formatDateLabel, formatTime, todayInTenant } from "@/lib/agenda";
import { buildDreRows, employmentTypeBadgeKey } from "@/lib/finance";
import { formatPrice } from "@/lib/public";

const CATEGORY_KEY: Record<FinancialCategory, string> = {
  SERVICE: "finance.category.SERVICE",
  PACKAGE: "finance.category.PACKAGE",
  SUBSCRIPTION: "finance.category.SUBSCRIPTION",
  PRODUCT: "finance.category.PRODUCT",
  OTHER_INCOME: "finance.category.OTHER_INCOME",
  TAX: "finance.category.TAX",
  CARD_FEE: "finance.category.CARD_FEE",
  SUPPLIES: "finance.category.SUPPLIES",
  COMMISSION: "finance.category.COMMISSION",
  RENT: "finance.category.RENT",
  UTILITY: "finance.category.UTILITY",
  MARKETING: "finance.category.MARKETING",
  PAYROLL: "finance.category.PAYROLL",
  PARTNER_PAYOUT: "finance.category.PARTNER_PAYOUT",
  OTHER_EXPENSE: "finance.category.OTHER_EXPENSE",
};

const INCOME_CATEGORIES: FinancialCategory[] = [
  "SERVICE",
  "PACKAGE",
  "SUBSCRIPTION",
  "PRODUCT",
  "OTHER_INCOME",
];
const EXPENSE_CATEGORIES = (
  Object.keys(CATEGORY_KEY) as FinancialCategory[]
).filter((category) => !INCOME_CATEGORIES.includes(category));

export type FinanceSection =
  | "cashflow"
  | "dre"
  | "entries"
  | "accounts"
  | "commissions"
  | "sales";

const ADMIN_SECTIONS: FinanceSection[] = ["entries", "commissions", "sales"];

const SECTION_META: Record<
  FinanceSection,
  { titleKey: string; descriptionKey: string }
> = {
  cashflow: {
    titleKey: "finance.section.cashflow.title",
    descriptionKey: "finance.section.cashflow.description",
  },
  dre: {
    titleKey: "finance.section.dre.title",
    descriptionKey: "finance.section.dre.description",
  },
  entries: {
    titleKey: "finance.section.entries.title",
    descriptionKey: "finance.section.entries.description",
  },
  accounts: {
    titleKey: "finance.section.accounts.title",
    descriptionKey: "finance.section.accounts.description",
  },
  commissions: {
    titleKey: "finance.section.commissions.title",
    descriptionKey: "finance.section.commissions.description",
  },
  sales: {
    titleKey: "finance.section.sales.title",
    descriptionKey: "finance.section.sales.description",
  },
};

const DRE_ROW_LABEL_KEY: Record<string, string> = {
  "Receita bruta": "finance.dre.row.grossRevenue",
  "(-) Deduções e taxas": "finance.dre.row.deductions",
  "(-) Custos e insumos": "finance.dre.row.costs",
  "(-) Despesas operacionais": "finance.dre.row.operatingExpenses",
  "(=) Lucro líquido": "finance.dre.row.netProfit",
  "Comissões apuradas": "finance.dre.row.commissionsAccrued",
  "Dízimo": "finance.dre.row.tithe",
  "Oferta": "finance.dre.row.offering",
  "Após dízimo/oferta": "finance.dre.row.afterTithe",
};

export function FinanceDashboard({ section }: { section: FinanceSection }) {
  const { t } = useI18n();
  const tRef = useRef(t);
  const meta = {
    title: t(SECTION_META[section].titleKey),
    description: t(SECTION_META[section].descriptionKey),
  };
  const today = todayInTenant();
  const [me, setMe] = useState<Me | null>(null);
  const [fromDate, setFromDate] = useState(`${today.slice(0, 7)}-01`);
  const [toDate, setToDate] = useState(today);
  const [accounts, setAccounts] = useState<FinancialAccount[]>([]);
  const [accountOptions, setAccountOptions] = useState<
    FinancialAccountOption[]
  >([]);
  const [balances, setBalances] = useState<AccountBalance[]>([]);
  const [entries, setEntries] = useState<FinancialEntry[]>([]);
  const [cash, setCash] = useState<CashFlow | null>(null);
  const [dre, setDre] = useState<Dre | null>(null);
  const [commissions, setCommissions] = useState<CommissionSummary | null>(
    null,
  );
  const [sales, setSales] = useState<SalesSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [accountName, setAccountName] = useState(() =>
    t("finance.accounts.defaultName"),
  );
  const [accountType, setAccountType] = useState<"CASH" | "BANK">("CASH");
  const [initialBalance, setInitialBalance] = useState("0.00");
  const [editingAccount, setEditingAccount] =
    useState<FinancialAccount | null>(null);

  const [entryAccount, setEntryAccount] = useState("");
  const [entryType, setEntryType] = useState<FinancialEntryType>("INCOME");
  const [entryCategory, setEntryCategory] =
    useState<FinancialCategory>("SERVICE");
  const [entryDescription, setEntryDescription] = useState("");
  const [entryAmount, setEntryAmount] = useState("100.00");
  const [entryCompetence, setEntryCompetence] = useState(today);
  const [entryStatus, setEntryStatus] = useState<"PENDING" | "PAID">("PAID");
  const [entryCashDate, setEntryCashDate] = useState(today);
  const [editingEntry, setEditingEntry] = useState<FinancialEntry | null>(null);

  const [commissionCollaborator, setCommissionCollaborator] = useState("");
  const [commissionDescription, setCommissionDescription] = useState("");
  const [commissionAmount, setCommissionAmount] = useState("0.00");
  const [commissionCompetence, setCommissionCompetence] = useState(today);
  const [commissionStatus, setCommissionStatus] = useState<"PENDING" | "PAID">(
    "PAID",
  );
  const [commissionCashDate, setCommissionCashDate] = useState(today);

  const isOwner = me?.role === "OWNER";
  const categories = useMemo(
    () => (entryType === "INCOME" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES),
    [entryType],
  );
  const commissionEntries = useMemo(
    () => entries.filter((entry) => entry.category === "COMMISSION"),
    [entries],
  );
  const selectAccounts = useMemo<{ id: string; name: string }[]>(
    () => (isOwner ? accounts : accountOptions),
    [isOwner, accounts, accountOptions],
  );

  useEffect(() => {
    tRef.current = t;
  }, [t]);

  const load = useCallback(async () => {
    if (!me) return;
    if (me.role === "COLLABORATOR") {
      setLoading(false);
      return;
    }
    if (me.role === "ADMIN" && !ADMIN_SECTIONS.includes(section)) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      if (me.role === "ADMIN") {
        const [optionData, entryData, commissionData, salesData] =
          await Promise.all([
            getFinancialAccountOptions(),
            getFinancialEntries(fromDate, toDate),
            getCommissions(fromDate, toDate),
            getSales(fromDate, toDate),
          ]);
        setAccountOptions(optionData);
        setEntries(entryData);
        setCommissions(commissionData);
        setSales(salesData);
        if (optionData.length > 0) {
          setEntryAccount((current) => current || optionData[0].id);
        }
      } else {
        const [
          accountData,
          balanceData,
          entryData,
          cashData,
          dreData,
          commissionData,
          salesData,
        ] = await Promise.all([
          getFinancialAccounts(),
          getAccountBalances(),
          getFinancialEntries(fromDate, toDate),
          getCashFlow(fromDate, toDate),
          getDre(fromDate, toDate),
          getCommissions(fromDate, toDate),
          getSales(fromDate, toDate),
        ]);
        setAccounts(accountData);
        setBalances(balanceData);
        setEntries(entryData);
        setCash(cashData);
        setDre(dreData);
        setCommissions(commissionData);
        setSales(salesData);
        if (accountData.length > 0) {
          setEntryAccount((current) => current || accountData[0].id);
        }
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : tRef.current("finance.loadError"),
      );
    } finally {
      setLoading(false);
    }
  }, [fromDate, me, section, toDate]);

  useEffect(() => {
    getMe()
      .then(setMe)
      .catch(() => {
        // AppShell redireciona para o login.
      });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSaveAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      if (editingAccount) {
        await updateFinancialAccount(editingAccount.id, {
          name: accountName.trim(),
        });
      } else {
        await createFinancialAccount({
          name: accountName.trim(),
          type: accountType,
          initial_balance: initialBalance,
        });
      }
      cancelAccountEdit();
      await load();
      setNotice(
        editingAccount
          ? t("finance.accounts.updated")
          : t("finance.accounts.created"),
      );
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("finance.accounts.saveError"),
      );
    } finally {
      setSaving(false);
    }
  }

  function startAccountEdit(account: FinancialAccount) {
    setEditingAccount(account);
    setAccountName(account.name);
    setAccountType(account.type);
    setInitialBalance(account.initial_balance);
    setError(null);
  }

  function cancelAccountEdit() {
    setEditingAccount(null);
    setAccountName(t("finance.accounts.defaultName"));
    setAccountType("CASH");
    setInitialBalance("0.00");
  }

  async function handleDeleteAccount(account: FinancialAccount) {
    if (
      !window.confirm(
        t("finance.accounts.confirmDelete", { name: account.name }),
      )
    ) {
      return;
    }
    setError(null);
    try {
      await deleteFinancialAccount(account.id);
      if (editingAccount?.id === account.id) cancelAccountEdit();
      await load();
      setNotice(t("finance.accounts.deleted"));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("finance.accounts.deleteError"),
      );
    }
  }

  async function handleSaveEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (!entryAccount) {
      setError(t("finance.accounts.needAccountEntry"));
      return;
    }
    setSaving(true);
    try {
      if (editingEntry) {
        await updateFinancialEntry(editingEntry.id, {
          account_id: entryAccount,
          category: entryCategory,
          description: entryDescription.trim(),
          amount: entryAmount,
          competence_date: entryCompetence,
          cash_date: entryStatus === "PAID" ? entryCashDate : null,
          status: entryStatus,
        });
      } else {
        await createFinancialEntry({
          account_id: entryAccount,
          type: entryType,
          category: entryCategory,
          description: entryDescription.trim(),
          amount: entryAmount,
          competence_date: entryCompetence,
          cash_date: entryStatus === "PAID" ? entryCashDate : null,
          status: entryStatus,
        });
      }
      cancelEntryEdit();
      await load();
      setNotice(
        editingEntry
          ? t("finance.entries.updated")
          : t("finance.entries.created"),
      );
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("finance.entries.saveError"),
      );
    } finally {
      setSaving(false);
    }
  }

  function startEntryEdit(entry: FinancialEntry) {
    setEditingEntry(entry);
    setEntryAccount(entry.account_id);
    setEntryType(entry.type);
    setEntryCategory(entry.category);
    setEntryDescription(entry.description);
    setEntryAmount(entry.amount);
    setEntryCompetence(entry.competence_date);
    setEntryStatus(entry.status);
    setEntryCashDate(entry.cash_date ?? entry.competence_date);
    setError(null);
  }

  function cancelEntryEdit() {
    setEditingEntry(null);
    setEntryAccount(selectAccounts[0]?.id ?? "");
    setEntryType("INCOME");
    setEntryCategory("SERVICE");
    setEntryDescription("");
    setEntryAmount("100.00");
    setEntryCompetence(today);
    setEntryStatus("PAID");
    setEntryCashDate(today);
  }

  async function handleDeleteEntry(entry: FinancialEntry) {
    if (
      !window.confirm(
        t("finance.entries.confirmDelete", {
          description: entry.description,
        }),
      )
    ) {
      return;
    }
    setError(null);
    try {
      await deleteFinancialEntry(entry.id);
      if (editingEntry?.id === entry.id) cancelEntryEdit();
      await load();
      setNotice(t("finance.entries.deleted"));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("finance.entries.deleteError"),
      );
    }
  }

  async function handleCreateCommission(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (!entryAccount) {
      setError(t("finance.accounts.needAccountCommission"));
      return;
    }
    const collaborator = commissions?.items.find(
      (item) => item.collaborator_id === commissionCollaborator,
    );
    const description =
      commissionDescription.trim() ||
      (collaborator
        ? t("finance.commissions.autoDescription", {
            name: collaborator.collaborator_name,
          })
        : t("finance.commissions.defaultDescription"));
    setSaving(true);
    try {
      await createFinancialEntry({
        account_id: entryAccount,
        type: "EXPENSE",
        category: "COMMISSION",
        description,
        amount: commissionAmount,
        competence_date: commissionCompetence,
        cash_date:
          commissionStatus === "PAID" ? commissionCashDate : null,
        status: commissionStatus,
      });
      setCommissionDescription("");
      setCommissionAmount("0.00");
      await load();
      setNotice(t("finance.commissions.createdNotice"));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("finance.commissions.createError"),
      );
    } finally {
      setSaving(false);
    }
  }

  async function markPaid(entry: FinancialEntry) {
    setError(null);
    try {
      await updateFinancialEntry(entry.id, {
        status: "PAID",
        cash_date: today,
      });
      await load();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("finance.entries.markPaidError"),
      );
    }
  }

  async function handleExport() {
    if (!isOwner) return;
    setError(null);
    try {
      const csv = await getFinanceCsv(fromDate, toDate);
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `sora-financeiro-${fromDate}-${toDate}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("finance.exportError"),
      );
    }
  }

  if (me && me.role === "COLLABORATOR") {
    return (
      <AppShell>
        <div className="page">
          <p className="error">{t("finance.restricted")}</p>
        </div>
      </AppShell>
    );
  }

  if (me && me.role === "ADMIN" && !ADMIN_SECTIONS.includes(section)) {
    return (
      <AppShell>
        <div className="page">
          <header className="page-header">
            <div>
              <h1>{meta.title}</h1>
              <p>{meta.description}</p>
            </div>
          </header>
          <p className="error">{t("finance.adminRestrictedSection")}</p>
        </div>
      </AppShell>
    );
  }

  const dreRows = dre ? buildDreRows(dre) : [];

  return (
    <AppShell>
      <div className="page">
        <header className="page-header">
          <div>
            <h1>{meta.title}</h1>
            <p>{meta.description}</p>
          </div>
          {section !== "accounts" ? (
            <div className="page-actions finance-datebar">
              <input
                aria-label={t("finance.date.from")}
                type="date"
                value={fromDate}
                onChange={(event) => setFromDate(event.target.value)}
              />
              <span className="muted-small">
                {t("finance.date.until")}
              </span>
              <input
                aria-label={t("finance.date.to")}
                type="date"
                value={toDate}
                onChange={(event) => setToDate(event.target.value)}
              />
              {isOwner ? (
                <button
                  className="button button-ghost button-small"
                  type="button"
                  onClick={handleExport}
                >
                  {t("finance.exportCsv")}
                </button>
              ) : null}
            </div>
          ) : null}
        </header>

        {error ? <p className="error">{error}</p> : null}
        {notice ? <p className="public-notice">{notice}</p> : null}

        {section === "cashflow" ? (
          <section className="stats">
            <article className="stat">
              <div className="stat-label">
                {t("finance.cashflow.openingBalance")}
              </div>
              <div className="stat-value">
                {formatPrice(cash?.opening_balance ?? null)}
              </div>
              <div className="stat-note">
                {t("finance.cashflow.openingNote")}
              </div>
            </article>
            <article className="stat">
              <div className="stat-label">
                {t("finance.cashflow.inflows")}
              </div>
              <div className="stat-value">
                {formatPrice(cash?.inflows ?? null)}
              </div>
              <div className="stat-note">
                {t("finance.cashflow.inflowsNote")}
              </div>
            </article>
            <article className="stat">
              <div className="stat-label">
                {t("finance.cashflow.outflows")}
              </div>
              <div className="stat-value">
                {formatPrice(cash?.outflows ?? null)}
              </div>
              <div className="stat-note">
                {t("finance.cashflow.outflowsNote")}
              </div>
            </article>
            <article className="stat">
              <div className="stat-label">
                {t("finance.cashflow.closingBalance")}
              </div>
              <div className="stat-value">
                {formatPrice(cash?.closing_balance ?? null)}
              </div>
              <div className="stat-note">
                {t("finance.cashflow.closingNote")}
              </div>
            </article>
          </section>
        ) : null}

        {section === "cashflow" ? (
          <div className="finance-grid">
            <section className="panel">
              <div className="panel-title">
                <h2>{t("finance.cashflow.title")}</h2>
                <span className="muted-small">
                  {formatDateLabel(fromDate)} — {formatDateLabel(toDate)}
                </span>
              </div>
              {loading ? (
                <p className="table-empty">
                  {t("finance.cashflow.loading")}
                </p>
              ) : (
                <table className="data-table finance-summary">
                  <tbody>
                    <tr>
                      <td>{t("finance.cashflow.opening")}</td>
                      <td className="price-cell">
                        {formatPrice(cash?.opening_balance ?? null)}
                      </td>
                    </tr>
                    <tr>
                      <td>{t("finance.cashflow.realizedInflows")}</td>
                      <td className="price-cell positive">
                        + {formatPrice(cash?.inflows ?? null)}
                      </td>
                    </tr>
                    <tr>
                      <td>{t("finance.cashflow.realizedOutflows")}</td>
                      <td className="price-cell negative">
                        − {formatPrice(cash?.outflows ?? null)}
                      </td>
                    </tr>
                    <tr>
                      <td>
                        <strong>
                          {t("finance.cashflow.closingBalance")}
                        </strong>
                      </td>
                      <td className="price-cell">
                        <strong>
                          {formatPrice(cash?.closing_balance ?? null)}
                        </strong>
                      </td>
                    </tr>
                  </tbody>
                </table>
              )}
            </section>
          </div>
        ) : null}

        {section === "dre" ? (
          <div className="finance-grid">
            <section className="panel">
              <div className="panel-title">
                <h2>{t("finance.dre.title")}</h2>
                {dre?.tithe_enabled ? (
                  <span className="pill pill-active">
                    {t("finance.dre.titheActive")}
                  </span>
                ) : null}
              </div>
              {loading || !dre ? (
                <p className="table-empty">{t("finance.dre.loading")}</p>
              ) : (
                <table className="data-table finance-summary">
                  <tbody>
                    {dreRows.map((row) => (
                      <tr key={row.label}>
                        <td>
                          {DRE_ROW_LABEL_KEY[row.label]
                            ? t(DRE_ROW_LABEL_KEY[row.label])
                            : row.label}
                        </td>
                        <td
                          className={`price-cell ${
                            row.negative
                              ? "negative"
                              : row.highlight
                                ? "positive"
                                : ""
                          }`}
                        >
                          {row.negative ? "− " : ""}
                          {formatPrice(row.value)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>
        ) : null}

        {section === "accounts" ? (
          <div className="admin-grid finance-grid">
            <section className="panel">
              <div className="panel-title">
                <h2>{t("finance.accounts.title")}</h2>
                <span className="muted-small">
                  {t("finance.accounts.count", {
                    count: balances.length,
                  })}
                </span>
              </div>
              {balances.length === 0 ? (
                <p className="table-empty">
                  {t("finance.accounts.empty")}
                </p>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t("finance.accounts.colAccount")}</th>
                      <th>{t("finance.accounts.colType")}</th>
                      <th>{t("finance.accounts.colInitialBalance")}</th>
                      <th>{t("finance.accounts.colCurrentBalance")}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {balances.map((account) => (
                      <tr key={account.account_id}>
                        <td>
                          <strong>{account.name}</strong>
                        </td>
                        <td>
                          {account.type === "CASH"
                            ? t("finance.accounts.typeCash")
                            : t("finance.accounts.typeBank")}
                        </td>
                        <td className="price-cell">
                          {formatPrice(account.initial_balance)}
                        </td>
                        <td className="price-cell">
                          {formatPrice(account.balance)}
                        </td>
                        <td>
                          <div className="row-actions">
                            <button
                              className="button button-ghost button-small"
                              type="button"
                              onClick={() => {
                                const found = accounts.find(
                                  (item) => item.id === account.account_id,
                                );
                                if (found) startAccountEdit(found);
                              }}
                            >
                              {t("finance.accounts.edit")}
                            </button>
                            <button
                              className="button button-ghost button-small button-danger"
                              type="button"
                              onClick={() => {
                                const found = accounts.find(
                                  (item) => item.id === account.account_id,
                                );
                                if (found) void handleDeleteAccount(found);
                              }}
                            >
                              {t("finance.accounts.delete")}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="panel">
              <div className="panel-title">
                <h2>
                  {editingAccount
                    ? t("finance.accounts.editTitle")
                    : t("finance.accounts.newTitle")}
                </h2>
                {editingAccount ? (
                  <button
                    className="button button-ghost button-small"
                    type="button"
                    onClick={cancelAccountEdit}
                  >
                    {t("finance.accounts.cancelEdit")}
                  </button>
                ) : null}
              </div>
              <form onSubmit={handleSaveAccount}>
                <div className="field">
                  <label htmlFor="account-name">
                    {t("finance.accounts.name")}
                  </label>
                  <input
                    id="account-name"
                    value={accountName}
                    onChange={(event) => setAccountName(event.target.value)}
                    required
                  />
                </div>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="account-type">
                      {t("finance.accounts.type")}
                    </label>
                    <select
                      id="account-type"
                      value={accountType}
                      onChange={(event) =>
                        setAccountType(event.target.value as "CASH" | "BANK")
                      }
                      disabled={Boolean(editingAccount)}
                    >
                      <option value="CASH">
                        {t("finance.accounts.typeCash")}
                      </option>
                      <option value="BANK">
                        {t("finance.accounts.typeBank")}
                      </option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="account-balance">
                      {t("finance.accounts.initialBalance")}
                    </label>
                    <input
                      id="account-balance"
                      value={initialBalance}
                      onChange={(event) =>
                        setInitialBalance(event.target.value)
                      }
                      disabled={Boolean(editingAccount)}
                    />
                  </div>
                </div>
                {editingAccount ? (
                  <p className="muted-small">
                    {t("finance.accounts.editNote")}
                  </p>
                ) : null}
                <button className="button" type="submit" disabled={saving}>
                  {saving
                    ? t("finance.accounts.saving")
                    : editingAccount
                      ? t("finance.accounts.saveChanges")
                      : t("finance.accounts.create")}
                </button>
              </form>
            </section>
          </div>
        ) : null}

        {section === "entries" ? (
          <div className="admin-grid finance-grid">
            <section className="panel">
              <div className="panel-title">
                <h2>{t("finance.entries.title")}</h2>
                <span className="muted-small">
                  {t("finance.entries.count", {
                    count: entries.length,
                  })}
                </span>
              </div>
            {entries.length === 0 ? (
              <p className="table-empty">
                {t("finance.entries.empty")}
              </p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t("finance.entries.colCompetence")}</th>
                      <th>{t("finance.entries.colDescription")}</th>
                      <th>{t("finance.entries.colCategory")}</th>
                      <th>{t("finance.entries.colAmount")}</th>
                      <th>{t("finance.entries.colStatus")}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map((entry) => (
                      <tr key={entry.id}>
                        <td>{formatDateLabel(entry.competence_date)}</td>
                        <td>
                          <strong>{entry.description}</strong>
                          {entry.cash_date ? (
                            <div className="muted-small">
                              {t("finance.entries.cashDateShort", {
                                date: formatDateLabel(entry.cash_date),
                              })}
                            </div>
                          ) : null}
                        </td>
                        <td className="muted-small">
                          {t(CATEGORY_KEY[entry.category])}
                        </td>
                        <td
                          className={`price-cell ${
                            entry.type === "INCOME" ? "positive" : "negative"
                          }`}
                        >
                          {entry.type === "INCOME" ? "+" : "−"}{" "}
                          {formatPrice(entry.amount)}
                        </td>
                        <td>
                          <span
                            className={`pill ${
                              entry.status === "PAID" ? "pill-active" : ""
                            }`}
                          >
                            {entry.status === "PAID"
                              ? t("finance.entries.statusPaid")
                              : t("finance.entries.statusPending")}
                          </span>
                        </td>
                        <td>
                          <div className="row-actions">
                            <button
                              className="button button-ghost button-small"
                              type="button"
                              onClick={() => startEntryEdit(entry)}
                            >
                              {t("finance.entries.edit")}
                            </button>
                            {entry.status === "PENDING" ? (
                              <button
                                className="button button-ghost button-small"
                                type="button"
                                onClick={() => markPaid(entry)}
                              >
                                {t("finance.entries.markPaid")}
                              </button>
                            ) : null}
                            <button
                              className="button button-ghost button-small button-danger"
                              type="button"
                              onClick={() => handleDeleteEntry(entry)}
                            >
                              {t("finance.entries.delete")}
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
                {editingEntry
                  ? t("finance.entries.editTitle")
                  : t("finance.entries.newTitle")}
              </h2>
              {editingEntry ? (
                <button
                  className="button button-ghost button-small"
                  type="button"
                  onClick={cancelEntryEdit}
                >
                  {t("finance.entries.cancelEdit")}
                </button>
              ) : null}
            </div>
            <form onSubmit={handleSaveEntry}>
              <div className="field">
                <label htmlFor="entry-account">
                  {t("finance.entries.account")}
                </label>
                <select
                  id="entry-account"
                  value={entryAccount}
                  onChange={(event) => setEntryAccount(event.target.value)}
                  required
                >
                  <option value="">{t("finance.entries.select")}</option>
                  {selectAccounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="entry-type">
                    {t("finance.entries.type")}
                  </label>
                  <select
                    id="entry-type"
                    value={entryType}
                    onChange={(event) => {
                      const type = event.target.value as FinancialEntryType;
                      setEntryType(type);
                      setEntryCategory(
                        type === "INCOME" ? "SERVICE" : "RENT",
                      );
                    }}
                    disabled={Boolean(editingEntry)}
                  >
                    <option value="INCOME">
                      {t("finance.entries.typeIncome")}
                    </option>
                    <option value="EXPENSE">
                      {t("finance.entries.typeExpense")}
                    </option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="entry-category">
                    {t("finance.entries.category")}
                  </label>
                  <select
                    id="entry-category"
                    value={entryCategory}
                    onChange={(event) =>
                      setEntryCategory(
                        event.target.value as FinancialCategory,
                      )
                    }
                  >
                    {categories.map((category) => (
                      <option key={category} value={category}>
                        {t(CATEGORY_KEY[category])}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="field">
                <label htmlFor="entry-description">
                  {t("finance.entries.description")}
                </label>
                <input
                  id="entry-description"
                  value={entryDescription}
                  onChange={(event) => setEntryDescription(event.target.value)}
                  required
                />
              </div>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="entry-amount">
                    {t("finance.entries.amount")}
                  </label>
                  <input
                    id="entry-amount"
                    value={entryAmount}
                    onChange={(event) => setEntryAmount(event.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="entry-competence">
                    {t("finance.entries.competence")}
                  </label>
                  <input
                    id="entry-competence"
                    type="date"
                    value={entryCompetence}
                    onChange={(event) => setEntryCompetence(event.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="entry-status">
                    {t("finance.entries.status")}
                  </label>
                  <select
                    id="entry-status"
                    value={entryStatus}
                    onChange={(event) =>
                      setEntryStatus(event.target.value as "PENDING" | "PAID")
                    }
                  >
                    <option value="PAID">
                      {t("finance.entries.statusPaid")}
                    </option>
                    <option value="PENDING">
                      {t("finance.entries.statusPending")}
                    </option>
                  </select>
                </div>
                {entryStatus === "PAID" ? (
                  <div className="field">
                    <label htmlFor="entry-cash">
                      {t("finance.entries.cashDate")}
                    </label>
                    <input
                      id="entry-cash"
                      type="date"
                      value={entryCashDate}
                      onChange={(event) => setEntryCashDate(event.target.value)}
                    />
                  </div>
                ) : null}
              </div>
              <button className="button" type="submit" disabled={saving}>
                {saving
                  ? t("finance.entries.saving")
                  : editingEntry
                    ? t("finance.entries.saveChanges")
                    : t("finance.entries.create")}
              </button>
            </form>
          </section>
        </div>
        ) : null}

        {section === "commissions" ? (
          <>
            <div className="admin-grid finance-grid">
              <section className="panel">
                <div className="panel-title">
                  <h2>{t("finance.commissions.title")}</h2>
                  <span className="muted-small">
                    {t("finance.commissions.total", {
                      amount:
                        formatPrice(commissions?.total ?? null) ?? "",
                    })}
                  </span>
                </div>
                <p className="muted-small commission-hint">
                  {t("finance.commissions.hintBefore")}
                  <a href="/equipe">
                    {t("finance.commissions.hintLink")}
                  </a>
                  {t("finance.commissions.hintAfter")}
                </p>
                {!commissions || commissions.items.length === 0 ? (
                  <p className="table-empty">
                    {t("finance.commissions.empty")}
                  </p>
                ) : (
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>{t("finance.commissions.colProfessional")}</th>
                        <th>{t("finance.commissions.colScheduleSales")}</th>
                        <th>{t("finance.commissions.colRevenue")}</th>
                        <th>{t("finance.commissions.colCommission")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {commissions.items.map((item) => (
                        <tr key={item.collaborator_id}>
                          <td>
                            <strong>{item.collaborator_name}</strong>
                            <div className="muted-small">
                              <span className="pill">
                                {t(
                                  employmentTypeBadgeKey(
                                    item.employment_type,
                                  ),
                                )}
                              </span>
                            </div>
                          </td>
                          <td>
                            {item.completed_appointments} / {item.completed_sales}
                          </td>
                          <td className="price-cell">
                            {formatPrice(item.gross_revenue)}
                          </td>
                          <td className="price-cell">
                            {formatPrice(item.commission_amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>

              <section className="panel">
                <div className="panel-title">
                  <h2>{t("finance.commissions.formTitle")}</h2>
                </div>
                <form onSubmit={handleCreateCommission}>
                  <div className="field">
                    <label htmlFor="commission-account">
                      {t("finance.commissions.account")}
                    </label>
                    <select
                      id="commission-account"
                      value={entryAccount}
                      onChange={(event) => setEntryAccount(event.target.value)}
                      required
                    >
                      <option value="">
                        {t("finance.commissions.select")}
                      </option>
                      {selectAccounts.map((account) => (
                        <option key={account.id} value={account.id}>
                          {account.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="commission-collaborator">
                      {t("finance.commissions.professional")}
                    </label>
                    <select
                      id="commission-collaborator"
                      value={commissionCollaborator}
                      onChange={(event) =>
                        setCommissionCollaborator(event.target.value)
                      }
                    >
                      <option value="">
                        {t("finance.commissions.unlinked")}
                      </option>
                      {(commissions?.items ?? []).map((item) => (
                        <option
                          key={item.collaborator_id}
                          value={item.collaborator_id}
                        >
                          {item.collaborator_name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="commission-description">
                      {t("finance.commissions.description")}
                    </label>
                    <input
                      id="commission-description"
                      value={commissionDescription}
                      onChange={(event) =>
                        setCommissionDescription(event.target.value)
                      }
                      placeholder={t(
                        "finance.commissions.descriptionPlaceholder",
                      )}
                    />
                  </div>
                  <div className="form-grid">
                    <div className="field">
                      <label htmlFor="commission-amount">
                        {t("finance.commissions.amount")}
                      </label>
                      <input
                        id="commission-amount"
                        value={commissionAmount}
                        onChange={(event) =>
                          setCommissionAmount(event.target.value)
                        }
                        required
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="commission-competence">
                        {t("finance.commissions.competence")}
                      </label>
                      <input
                        id="commission-competence"
                        type="date"
                        value={commissionCompetence}
                        onChange={(event) =>
                          setCommissionCompetence(event.target.value)
                        }
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="commission-status">
                        {t("finance.commissions.status")}
                      </label>
                      <select
                        id="commission-status"
                        value={commissionStatus}
                        onChange={(event) =>
                          setCommissionStatus(
                            event.target.value as "PENDING" | "PAID",
                          )
                        }
                      >
                        <option value="PAID">
                          {t("finance.commissions.statusPaid")}
                        </option>
                        <option value="PENDING">
                          {t("finance.commissions.statusPending")}
                        </option>
                      </select>
                    </div>
                    {commissionStatus === "PAID" ? (
                      <div className="field">
                        <label htmlFor="commission-cash">
                          {t("finance.commissions.cashDate")}
                        </label>
                        <input
                          id="commission-cash"
                          type="date"
                          value={commissionCashDate}
                          onChange={(event) =>
                            setCommissionCashDate(event.target.value)
                          }
                        />
                      </div>
                    ) : null}
                  </div>
                  <button className="button" type="submit" disabled={saving}>
                    {saving
                      ? t("finance.commissions.submitting")
                      : t("finance.commissions.submit")}
                  </button>
                </form>
              </section>
            </div>

            <div className="finance-grid">
              <section className="panel">
                <div className="panel-title">
                  <h2>{t("finance.commissions.periodTitle")}</h2>
                  <span className="muted-small">
                    {t("finance.commissions.periodCount", {
                      count: commissionEntries.length,
                    })}
                  </span>
                </div>
                {commissionEntries.length === 0 ? (
                  <p className="table-empty">
                    {t("finance.commissions.periodEmpty")}
                  </p>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>{t("finance.commissions.colCompetence")}</th>
                          <th>{t("finance.commissions.colDescription")}</th>
                          <th>{t("finance.commissions.colAmount")}</th>
                          <th>{t("finance.commissions.colStatus")}</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {commissionEntries.map((entry) => (
                          <tr key={entry.id}>
                            <td>{formatDateLabel(entry.competence_date)}</td>
                            <td>
                              <strong>{entry.description}</strong>
                              {entry.cash_date ? (
                                <div className="muted-small">
                                  {t("finance.entries.cashDateShort", {
                                    date: formatDateLabel(entry.cash_date),
                                  })}
                                </div>
                              ) : null}
                            </td>
                            <td className="price-cell negative">
                              − {formatPrice(entry.amount)}
                            </td>
                            <td>
                              <span
                                className={`pill ${
                                  entry.status === "PAID" ? "pill-active" : ""
                                }`}
                              >
                                {entry.status === "PAID"
                                  ? t("finance.commissions.statusPaid")
                                  : t(
                                      "finance.commissions.statusPending",
                                    )}
                              </span>
                            </td>
                            <td>
                              <div className="row-actions">
                                {entry.status === "PENDING" ? (
                                  <button
                                    className="button button-ghost button-small"
                                    type="button"
                                    onClick={() => markPaid(entry)}
                                  >
                                    {t("finance.commissions.markPaid")}
                                  </button>
                                ) : null}
                                <button
                                  className="button button-ghost button-small button-danger"
                                  type="button"
                                  onClick={() => handleDeleteEntry(entry)}
                                >
                                  {t("finance.commissions.delete")}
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
            </div>
          </>
        ) : null}

        {section === "sales" ? (
          <div className="finance-grid">
            <section className="panel">
              <div className="panel-title">
                <h2>{t("finance.sales.title")}</h2>
                <span className="muted-small">
                  {t("finance.sales.netTotal", {
                    amount:
                      formatPrice(sales?.net_total ?? null) ?? "",
                  })}
                </span>
              </div>
              {!sales || sales.items.length === 0 ? (
                <p className="table-empty">
                  {t("finance.sales.empty")}
                </p>
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>{t("finance.sales.colTime")}</th>
                        <th>{t("finance.sales.colClient")}</th>
                        <th>{t("finance.sales.colGross")}</th>
                        <th>{t("finance.sales.colNet")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sales.items.map((item) => (
                        <tr key={item.appointment_id}>
                          <td className="muted-small">
                            {formatTime(item.starts_at)}
                          </td>
                          <td>
                            <strong>{item.client_name}</strong>
                            <div className="muted-small">
                              {item.service_name}
                            </div>
                          </td>
                          <td className="price-cell">
                            {formatPrice(item.gross_amount)}
                          </td>
                          <td className="price-cell">
                            {formatPrice(item.net_amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}

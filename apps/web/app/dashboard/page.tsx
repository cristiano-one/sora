"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { AppShell } from "@/components/app-shell";
import { useI18n } from "@/components/i18n-provider";
import {
  getAccountBalances,
  getAiSummary,
  getAppointments,
  getCashFlow,
  getClients,
  getMe,
  getMyCommission,
  type AccountBalance,
  type AiSummary,
  type Appointment,
  type CashFlow,
  type Me,
} from "@/lib/api";
import { todayInTenant } from "@/lib/agenda";
import { sumMoney } from "@/lib/finance";
import { formatPrice } from "@/lib/public";

export default function DashboardPage() {
  const { t } = useI18n();
  const today = todayInTenant();
  const monthStart = `${today.slice(0, 7)}-01`;
  const [me, setMe] = useState<Me | null>(null);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [clientsCount, setClientsCount] = useState<number | null>(null);
  const [commission, setCommission] = useState("0.00");
  const [aiSummary, setAiSummary] = useState<AiSummary | null>(null);
  const [cashFlow, setCashFlow] = useState<CashFlow | null>(null);
  const [balances, setBalances] = useState<AccountBalance[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [user, agenda, clients, mine] = await Promise.all([
          getMe(),
          getAppointments(today),
          getClients(),
          getMyCommission(monthStart, today),
        ]);
        if (!active) return;
        setMe(user);
        setAppointments(agenda);
        setClientsCount(clients.length);
        setCommission(mine.total);

        if (user.role === "OWNER" || user.role === "ADMIN") {
          const summary = await getAiSummary();
          if (active) setAiSummary(summary);
        }
        if (user.role === "OWNER") {
          const [cash, accountBalances] = await Promise.all([
            getCashFlow(monthStart, today),
            getAccountBalances(),
          ]);
          if (!active) return;
          setCashFlow(cash);
          setBalances(accountBalances);
        }
      } catch {
        if (active) {
          setError(t("ops.dashboard.loadError"));
        }
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [monthStart, t, today]);

  const isManager = me?.role === "OWNER" || me?.role === "ADMIN";
  const isOwner = me?.role === "OWNER";
  const completed = appointments.filter(
    (item) => item.status === "COMPLETED",
  ).length;
  const pending = appointments.filter((item) =>
    ["SCHEDULED", "CONFIRMED", "PENDING_DEPOSIT"].includes(item.status),
  ).length;
  const totalBalance = sumMoney(balances.map((account) => account.balance));

  return (
    <AppShell>
      <div className="page">
        <header className="page-header">
          <div>
            {me ? (
              <span className="badge">
                {t(`role.${me.role}`, undefined, me.role)}
              </span>
            ) : null}
            <h1>
              {t("ops.dashboard.greeting", {
                name: me
                  ? me.full_name.split(" ")[0]
                  : t("ops.dashboard.welcomeName"),
              })}
            </h1>
            <p>{t("ops.dashboard.subtitle")}</p>
          </div>
        </header>

        {error ? <p className="error">{error}</p> : null}

        <section className="stats">
          <article className="stat">
            <div className="stat-label">
              {t("ops.dashboard.todaySchedule")}
            </div>
            <div className="stat-value">{appointments.length}</div>
            <div className="stat-note">
              {t("ops.dashboard.todayScheduleNote", {
                pending,
                completed,
              })}
            </div>
          </article>
          <article className="stat">
            <div className="stat-label">{t("ops.dashboard.clients")}</div>
            <div className="stat-value">{clientsCount ?? "…"}</div>
            <div className="stat-note">{t("ops.dashboard.clientsNote")}</div>
          </article>
          <article className="stat">
            <div className="stat-label">
              {t("ops.dashboard.myCommission")}
            </div>
            <div className="stat-value">{formatPrice(commission)}</div>
            <div className="stat-note">
              {t("ops.dashboard.myCommissionNote")}
            </div>
          </article>
          {isManager ? (
            <article className="stat">
              <div className="stat-label">
                {t("ops.dashboard.aiConversations")}
              </div>
              <div className="stat-value">
                {aiSummary?.open_conversations ?? "…"}
              </div>
              <div className="stat-note">
                {t("ops.dashboard.aiMessagesToday", {
                  count: aiSummary?.messages_today ?? 0,
                })}
              </div>
            </article>
          ) : null}
          {isOwner ? (
            <>
              <article className="stat">
                <div className="stat-label">
                  {t("ops.dashboard.monthInflows")}
                </div>
                <div className="stat-value">
                  {cashFlow ? formatPrice(cashFlow.inflows) : "…"}
                </div>
                <div className="stat-note">
                  {t("ops.dashboard.monthInflowsNote", { date: today })}
                </div>
              </article>
              <article className="stat">
                <div className="stat-label">
                  {t("ops.dashboard.accountBalance")}
                </div>
                <div className="stat-value">{formatPrice(totalBalance)}</div>
                <div className="stat-note">
                  {t("ops.dashboard.accountBalanceNote", {
                    count: balances.length,
                  })}
                </div>
              </article>
            </>
          ) : null}
        </section>

        <section className="grid">
          <Link href="/agenda" className="panel panel-link">
            <h2>{t("ops.dashboard.cardAgendaTitle")}</h2>
            <p>{t("ops.dashboard.cardAgendaDesc")}</p>
            <div className="soon">{t("ops.dashboard.cardAgendaCta")}</div>
          </Link>
          <Link href="/clientes" className="panel panel-link">
            <h2>{t("ops.dashboard.cardClientsTitle")}</h2>
            <p>{t("ops.dashboard.cardClientsDesc")}</p>
            <div className="soon">{t("ops.dashboard.cardClientsCta")}</div>
          </Link>
          <Link href="/minha-comissao" className="panel panel-link">
            <h2>{t("ops.dashboard.cardCommissionTitle")}</h2>
            <p>{t("ops.dashboard.cardCommissionDesc")}</p>
            <div className="soon">{t("ops.dashboard.cardCommissionCta")}</div>
          </Link>
          {isManager ? (
            <>
              <Link href="/catalogo" className="panel panel-link">
                <h2>{t("ops.dashboard.cardCatalogTitle")}</h2>
                <p>{t("ops.dashboard.cardCatalogDesc")}</p>
                <div className="soon">{t("ops.dashboard.cardCatalogCta")}</div>
              </Link>
              <Link href="/equipe" className="panel panel-link">
                <h2>{t("ops.dashboard.cardTeamTitle")}</h2>
                <p>{t("ops.dashboard.cardTeamDesc")}</p>
                <div className="soon">{t("ops.dashboard.cardTeamCta")}</div>
              </Link>
              <Link href="/assinaturas/assinantes" className="panel panel-link">
                <h2>{t("ops.dashboard.cardSubscriptionsTitle")}</h2>
                <p>{t("ops.dashboard.cardSubscriptionsDesc")}</p>
                <div className="soon">
                  {t("ops.dashboard.cardSubscriptionsCta")}
                </div>
              </Link>
              <Link href="/sora-ia" className="panel panel-link">
                <h2>{t("ops.dashboard.cardSoraTitle")}</h2>
                <p>{t("ops.dashboard.cardSoraDesc")}</p>
                <div className="soon">{t("ops.dashboard.cardSoraCta")}</div>
              </Link>
              {isOwner ? (
                <Link
                  href="/financeiro/fluxo-caixa"
                  className="panel panel-link"
                >
                  <h2>{t("ops.dashboard.cardFinanceTitle")}</h2>
                  <p>{t("ops.dashboard.cardFinanceDesc")}</p>
                  <div className="soon">
                    {t("ops.dashboard.cardFinanceCta")}
                  </div>
                </Link>
              ) : null}
              <Link href="/configuracoes" className="panel panel-link">
                <h2>{t("ops.dashboard.cardSettingsTitle")}</h2>
                <p>{t("ops.dashboard.cardSettingsDesc")}</p>
                <div className="soon">
                  {t("ops.dashboard.cardSettingsCta")}
                </div>
              </Link>
            </>
          ) : null}
        </section>
      </div>
    </AppShell>
  );
}

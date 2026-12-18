import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";

import {
  createFinancialEntry,
  getAccountBalances,
  getCashFlow,
  getCommissions,
  getFinancialAccountOptions,
  getFinancialEntries,
  type AccountBalance,
  type CashFlow,
  type CommissionSummary,
  type FinancialAccountOption,
  type FinancialCategory,
  type FinancialEntry,
  type FinancialEntryStatus,
  type FinancialEntryType,
  type Me,
} from "../api";
import { friendlyApiError, isForbiddenError } from "../errors";
import {
  accountTypeLabel,
  categoriesForType,
  financeCategoryLabel,
  financeEntryStatusLabel,
  financeEntryTypeLabel,
  monthLabel,
  monthRange,
  shiftMonth,
  sumMoney,
} from "../finance";
import { formatDateLabel, formatPrice, todayInTenant } from "../format";
import { useI18n } from "../I18nProvider";
import { interpolate } from "../i18n";
import { normalizeMoneyInput } from "../money";
import { canAccessFinance } from "../tabs";
import { useTheme } from "../ThemeProvider";

export function FinanceScreen({ me }: { me: Me }) {
  const { colors, ui } = useTheme();
  const { t, locale } = useI18n();
  const allowed = canAccessFinance(me);
  const isOwner = me.role === "OWNER";
  const [anchor, setAnchor] = useState(todayInTenant());
  const period = useMemo(() => monthRange(anchor), [anchor]);
  const [balances, setBalances] = useState<AccountBalance[]>([]);
  const [cashFlow, setCashFlow] = useState<CashFlow | null>(null);
  const [accountOptions, setAccountOptions] = useState<
    FinancialAccountOption[]
  >([]);
  const [entries, setEntries] = useState<FinancialEntry[]>([]);
  const [commissions, setCommissions] = useState<CommissionSummary | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [accountId, setAccountId] = useState<string | null>(null);
  const [entryType, setEntryType] = useState<FinancialEntryType>("INCOME");
  const [category, setCategory] = useState<FinancialCategory>(
    categoriesForType("INCOME")[0],
  );
  const [description, setDescription] = useState("");
  const [amountInput, setAmountInput] = useState("");
  const [entryStatus, setEntryStatus] =
    useState<FinancialEntryStatus>("PAID");

  const categoryOptions = categoriesForType(entryType);
  const totalBalance = useMemo(
    () => sumMoney(balances.map((item) => item.balance)),
    [balances],
  );

  const load = useCallback(
    async (isRefresh = false) => {
      if (!allowed) return;
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        if (isOwner) {
          const [balanceData, flowData, entryData, commissionData] =
            await Promise.all([
              getAccountBalances(),
              getCashFlow(period.fromDate, period.toDate),
              getFinancialEntries(period.fromDate, period.toDate),
              getCommissions(period.fromDate, period.toDate),
            ]);
          const options: FinancialAccountOption[] = balanceData.map(
            (account) => ({
              id: account.account_id,
              name: account.name,
              type: account.type,
              is_active: true,
            }),
          );
          setBalances(balanceData);
          setCashFlow(flowData);
          setEntries(entryData);
          setCommissions(commissionData);
          setAccountOptions(options);
          setAccountId((current) =>
            current && options.some((option) => option.id === current)
              ? current
              : (options[0]?.id ?? null),
          );
        } else {
          const [optionData, entryData, commissionData] = await Promise.all([
            getFinancialAccountOptions(),
            getFinancialEntries(period.fromDate, period.toDate),
            getCommissions(period.fromDate, period.toDate),
          ]);
          const activeOptions = optionData.filter(
            (option) => option.is_active,
          );
          setBalances([]);
          setCashFlow(null);
          setEntries(entryData);
          setCommissions(commissionData);
          setAccountOptions(activeOptions);
          setAccountId((current) =>
            current &&
            activeOptions.some((option) => option.id === current)
              ? current
              : (activeOptions[0]?.id ?? null),
          );
        }
        setForbidden(false);
        setError(null);
      } catch (err) {
        if (isForbiddenError(err)) {
          setForbidden(true);
          setError(null);
          setBalances([]);
          setCashFlow(null);
          setAccountOptions([]);
          setEntries([]);
          setCommissions(null);
        } else {
          setError(
            friendlyApiError(
              err,
              t("finance.loadError", "Falha ao carregar o financeiro."),
              {
                403: t(
                  "finance.ownerOnly",
                  "O financeiro é restrito a gestores (OWNER/ADMIN).",
                ),
              },
            ),
          );
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [allowed, isOwner, period.fromDate, period.toDate, t],
  );

  useEffect(() => {
    // Carga do período selecionado.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function handleCreateEntry() {
    if (!accountId) {
      setError(
        t(
          "finance.selectAccount",
          "Selecione uma conta/caixa para o lançamento.",
        ),
      );
      return;
    }
    const amount = normalizeMoneyInput(amountInput);
    if (!amount) {
      setError(
        t("finance.invalidAmount", "Informe um valor válido e maior que zero."),
      );
      return;
    }
    if (description.trim().length < 2) {
      setError(
        t(
          "finance.invalidDescription",
          "Informe uma descrição com pelo menos 2 caracteres.",
        ),
      );
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const today = todayInTenant();
      await createFinancialEntry({
        account_id: accountId,
        type: entryType,
        category,
        description: description.trim(),
        amount,
        competence_date: today,
        cash_date: entryStatus === "PAID" ? today : null,
        status: entryStatus,
      });
      setDescription("");
      setAmountInput("");
      setNotice(t("finance.entryRegistered", "Lançamento registrado."));
      await load();
    } catch (err) {
      setError(
        friendlyApiError(
          err,
          t(
            "finance.createError",
            "Não foi possível registrar o lançamento.",
          ),
          {
            403: t(
              "finance.ownerOnly",
              "O financeiro é restrito a gestores (OWNER/ADMIN).",
            ),
          },
        ),
      );
    } finally {
      setSaving(false);
    }
  }

  if (!allowed || forbidden) {
    return (
      <View style={[ui.screen, { padding: 18 }]}>
        <Text style={ui.title}>
          {t("finance.title", "Financeiro e caixa")}
        </Text>
        <Text style={[ui.empty, { marginTop: 12 }]}>
          {t(
            "finance.restrictedText",
            "Acesso restrito a gestores (OWNER/ADMIN). Colaboradores não visualizam dados financeiros.",
          )}
        </Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={ui.screen}
      contentContainerStyle={ui.scroll}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => load(true)}
          tintColor={colors.primaryText}
        />
      }
    >
      <View style={ui.header}>
        <View style={{ flex: 1 }}>
          <Text style={ui.title}>
            {t("finance.title", "Financeiro e caixa")}
          </Text>
          <Text style={ui.subtitle}>
            {isOwner
              ? t(
                  "finance.subtitle",
                  "Fluxo de caixa, saldos, lançamentos e comissões da clínica.",
                )
              : t(
                  "finance.subtitleAdmin",
                  "Lançamentos e comissões da clínica.",
                )}
          </Text>
        </View>
      </View>

      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          marginBottom: 14,
        }}
      >
        <Pressable
          style={ui.buttonGhost}
          onPress={() => setAnchor(shiftMonth(anchor, -1))}
        >
          <Text style={ui.buttonGhostText}>←</Text>
        </Pressable>
        <View style={[ui.buttonGhost, { flex: 1 }]}>
          <Text style={ui.buttonGhostText}>
            {monthLabel(anchor, locale)}
          </Text>
        </View>
        <Pressable
          style={ui.buttonGhost}
          onPress={() => setAnchor(shiftMonth(anchor, 1))}
        >
          <Text style={ui.buttonGhostText}>→</Text>
        </Pressable>
      </View>

      {error ? <Text style={ui.error}>{error}</Text> : null}
      {notice ? (
        <Text
          style={{
            color: colors.success,
            fontSize: 12,
            marginTop: 10,
            marginBottom: 4,
          }}
        >
          {notice}
        </Text>
      ) : null}

      {loading ? (
        <ActivityIndicator
          style={{ marginVertical: 24 }}
          color={colors.primaryText}
        />
      ) : (
        <>
          {isOwner ? (
            <>
              <Text style={ui.sectionTitle}>
                {t("finance.cashFlow", "Fluxo de caixa")}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 16 }}>
                <SummaryCard
                  label={t("finance.openingBalance", "Saldo inicial")}
                  value={formatPrice(cashFlow?.opening_balance ?? "0.00")}
                />
                <SummaryCard
                  label={t("finance.inflows", "Entradas")}
                  value={formatPrice(cashFlow?.inflows ?? "0.00")}
                  tone={colors.success}
                />
                <SummaryCard
                  label={t("finance.outflows", "Saídas")}
                  value={formatPrice(cashFlow?.outflows ?? "0.00")}
                  tone={colors.danger}
                />
                <SummaryCard
                  label={t("finance.closingBalance", "Saldo final")}
                  value={formatPrice(cashFlow?.closing_balance ?? "0.00")}
                  tone={colors.primaryText}
                />
              </View>

              <Text style={ui.sectionTitle}>
                {interpolate(
                  t("finance.balancesTitle", "Saldo em contas · {total}"),
                  { total: formatPrice(totalBalance) },
                )}
              </Text>
              {balances.length === 0 ? (
                <Text style={[ui.empty, { marginBottom: 16 }]}>
                  {t(
                    "finance.noAccounts",
                    "Nenhuma conta/caixa cadastrada.",
                  )}
                </Text>
              ) : (
                balances.map((account) => (
                  <View key={account.account_id} style={ui.card}>
                    <View style={ui.spaceBetween}>
                      <View style={{ flex: 1 }}>
                        <Text
                          style={{
                            color: colors.text,
                            fontSize: 13,
                            fontWeight: "700",
                          }}
                        >
                          {account.name}
                        </Text>
                        <Text style={{ color: colors.muted, fontSize: 11, marginTop: 2 }}>
                          {interpolate(
                            t(
                              "finance.accountLine",
                              "{type} · inicial {amount}",
                            ),
                            {
                              type: accountTypeLabel(account.type, locale),
                              amount: formatPrice(account.initial_balance),
                            },
                          )}
                        </Text>
                      </View>
                      <Text
                        style={{
                          color: colors.success,
                          fontSize: 14,
                          fontWeight: "800",
                        }}
                      >
                        {formatPrice(account.balance)}
                      </Text>
                    </View>
                  </View>
                ))
              )}
            </>
          ) : null}

          <Text style={ui.sectionTitle}>
            {t("finance.commissionsTitle", "Comissões do período")}
          </Text>
          {!commissions || commissions.items.length === 0 ? (
            <Text style={[ui.empty, { marginBottom: 16 }]}>
              {t(
                "finance.noCommissions",
                "Nenhuma comissão apurada no período.",
              )}
            </Text>
          ) : (
            <View style={[ui.card, { marginBottom: 16 }]}>
              {commissions.items.map((item) => {
                const isPayout =
                  item.employment_type === "PARTNER" ||
                  item.employment_type === "MEI";
                let employmentTag: string | null = null;
                if (isPayout) {
                  employmentTag = t("finance.commissionPayout", "Repasse");
                } else if (item.employment_type === "EMPLOYEE") {
                  employmentTag = t("finance.commissionPayroll", "Folha");
                }
                return (
                  <View
                    key={item.collaborator_id}
                    style={[
                      ui.spaceBetween,
                      {
                        paddingVertical: 8,
                        borderBottomColor: colors.divider,
                        borderBottomWidth: 1,
                      },
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          flexWrap: "wrap",
                          gap: 6,
                        }}
                      >
                        <Text style={{ color: colors.text, fontSize: 12, fontWeight: "700" }}>
                          {item.collaborator_name}
                        </Text>
                        {employmentTag ? (
                          <Text
                            style={{
                              color: isPayout ? colors.warning : colors.muted,
                              backgroundColor: isPayout
                                ? colors.warningSoft
                                : colors.neutralSoft,
                              fontSize: 9,
                              fontWeight: "700",
                              paddingHorizontal: 6,
                              paddingVertical: 1,
                              borderRadius: 6,
                              overflow: "hidden",
                            }}
                          >
                            {employmentTag}
                          </Text>
                        ) : null}
                      </View>
                      <Text style={{ color: colors.muted, fontSize: 10, marginTop: 2 }}>
                        {interpolate(
                          t(
                            "finance.commissionLine",
                            "{appointments} atendimento(s) · {sales} venda(s) · bruto {amount}",
                          ),
                          {
                            appointments: item.completed_appointments,
                            sales: item.completed_sales ?? 0,
                            amount: formatPrice(item.gross_revenue),
                          },
                        )}
                      </Text>
                    </View>
                    <Text style={{ color: colors.success, fontSize: 13, fontWeight: "800" }}>
                      {formatPrice(item.commission_amount)}
                    </Text>
                  </View>
                );
              })}
              <View style={[ui.spaceBetween, { paddingTop: 10 }]}>
                <Text style={{ color: colors.text, fontSize: 13, fontWeight: "700" }}>
                  {t("finance.total", "Total")}
                </Text>
                <Text style={{ color: colors.text, fontSize: 14, fontWeight: "800" }}>
                  {formatPrice(commissions.total)}
                </Text>
              </View>
            </View>
          )}

          <View style={ui.card}>
            <Text style={ui.sectionTitle}>
              {t("finance.newEntry", "Novo lançamento")}
            </Text>
            <Text style={ui.label}>{t("finance.type", "Tipo")}</Text>
            <View style={{ flexDirection: "row", gap: 8, marginBottom: 12 }}>
              {(["INCOME", "EXPENSE"] as FinancialEntryType[]).map((type) => {
                const selected = entryType === type;
                return (
                  <Pressable
                    key={type}
                    onPress={() => {
                      setEntryType(type);
                      setCategory(categoriesForType(type)[0]);
                    }}
                    style={[
                      ui.buttonGhost,
                      {
                        flex: 1,
                        borderColor: selected ? colors.primary : colors.border,
                        backgroundColor: selected
                          ? colors.primarySoft
                          : "transparent",
                      },
                    ]}
                  >
                    <Text
                      style={[
                        ui.buttonGhostText,
                        selected ? { color: colors.primaryText } : null,
                      ]}
                    >
                      {financeEntryTypeLabel(type, locale)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={ui.label}>
              {t("finance.account", "Conta / caixa")}
            </Text>
            {accountOptions.length === 0 ? (
              <Text style={[ui.empty, { marginBottom: 12 }]}>
                {t(
                  "finance.noAccountsWeb",
                  "Cadastre uma conta/caixa no painel web para lançar entradas e saídas.",
                )}
              </Text>
            ) : (
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  gap: 8,
                  marginBottom: 12,
                }}
              >
                {accountOptions.map((account) => {
                  const selected = accountId === account.id;
                  return (
                    <Pressable
                      key={account.id}
                      onPress={() => setAccountId(account.id)}
                      style={[
                        ui.buttonGhost,
                        {
                          borderColor: selected ? colors.primary : colors.border,
                          backgroundColor: selected
                            ? colors.primarySoft
                            : "transparent",
                        },
                      ]}
                    >
                      <Text
                        style={[
                          ui.buttonGhostText,
                          selected ? { color: colors.primaryText } : null,
                        ]}
                      >
                        {account.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}

            <Text style={ui.label}>
              {t("finance.categoryLabel", "Categoria")}
            </Text>
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                gap: 8,
                marginBottom: 12,
              }}
            >
              {categoryOptions.map((option) => {
                const selected = category === option;
                return (
                  <Pressable
                    key={option}
                    onPress={() => setCategory(option)}
                    style={[
                      ui.buttonGhost,
                      {
                        borderColor: selected ? colors.primary : colors.border,
                        backgroundColor: selected
                          ? colors.primarySoft
                          : "transparent",
                      },
                    ]}
                  >
                    <Text
                      style={[
                        ui.buttonGhostText,
                        selected ? { color: colors.primaryText } : null,
                      ]}
                    >
                      {financeCategoryLabel(option, locale)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={ui.label}>
              {t("finance.description", "Descrição")}
            </Text>
            <TextInput
              style={ui.input}
              value={description}
              onChangeText={setDescription}
              placeholder={t(
                "finance.descriptionPlaceholder",
                "Ex.: compra de insumos",
              )}
              placeholderTextColor={colors.placeholder}
            />
            <Text style={ui.label}>{t("finance.amount", "Valor")}</Text>
            <TextInput
              style={ui.input}
              value={amountInput}
              onChangeText={setAmountInput}
              keyboardType="decimal-pad"
              placeholder={t("common.moneyPlaceholder", "0,00")}
              placeholderTextColor={colors.placeholder}
            />
            <Text style={ui.label}>{t("finance.status", "Status")}</Text>
            <View style={{ flexDirection: "row", gap: 8, marginBottom: 12 }}>
              {(["PAID", "PENDING"] as FinancialEntryStatus[]).map((status) => {
                const selected = entryStatus === status;
                return (
                  <Pressable
                    key={status}
                    onPress={() => setEntryStatus(status)}
                    style={[
                      ui.buttonGhost,
                      {
                        flex: 1,
                        borderColor: selected ? colors.primary : colors.border,
                        backgroundColor: selected
                          ? colors.primarySoft
                          : "transparent",
                      },
                    ]}
                  >
                    <Text
                      style={[
                        ui.buttonGhostText,
                        selected ? { color: colors.primaryText } : null,
                      ]}
                    >
                      {financeEntryStatusLabel(status, locale)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Pressable
              disabled={saving || accountOptions.length === 0}
              onPress={() => void handleCreateEntry()}
              style={[
                ui.button,
                saving || accountOptions.length === 0 ? ui.buttonDisabled : null,
              ]}
            >
              <Text style={ui.buttonText}>
                {saving
                  ? t("finance.registering", "Registrando…")
                  : t("finance.register", "Registrar lançamento")}
              </Text>
            </Pressable>
          </View>

          <Text style={ui.sectionTitle}>
            {t("finance.entriesTitle", "Lançamentos")}
          </Text>
          {entries.length === 0 ? (
            <Text style={ui.empty}>
              {t("finance.noEntries", "Nenhum lançamento no período.")}
            </Text>
          ) : (
            entries.map((entry) => (
              <View key={entry.id} style={ui.card}>
                <View style={ui.spaceBetween}>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        color: colors.text,
                        fontSize: 13,
                        fontWeight: "700",
                      }}
                    >
                      {entry.description}
                    </Text>
                    <Text style={{ color: colors.muted, fontSize: 11, marginTop: 2 }}>
                      {financeCategoryLabel(entry.category, locale)} ·{" "}
                      {formatDateLabel(entry.competence_date)} ·{" "}
                      {financeEntryStatusLabel(entry.status, locale)}
                    </Text>
                  </View>
                  <Text
                    style={{
                      color:
                        entry.type === "INCOME"
                          ? colors.success
                          : colors.danger,
                      fontSize: 13,
                      fontWeight: "800",
                    }}
                  >
                    {entry.type === "INCOME" ? "+" : "−"}{" "}
                    {formatPrice(entry.amount)}
                  </Text>
                </View>
              </View>
            ))
          )}
        </>
      )}
    </ScrollView>
  );
}

function SummaryCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: string;
}) {
  const { colors, ui } = useTheme();
  return (
    <View style={[ui.card, { flex: 1, minWidth: "45%", marginBottom: 0 }]}>
      <Text style={{ color: colors.muted, fontSize: 9, fontWeight: "700" }}>
        {label.toUpperCase()}
      </Text>
      <Text
        style={{
          color: tone ?? colors.text,
          fontSize: 17,
          fontWeight: "800",
          marginTop: 2,
        }}
      >
        {value}
      </Text>
    </View>
  );
}

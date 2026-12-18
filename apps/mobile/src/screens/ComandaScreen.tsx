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
  addSaleItem,
  applySaleCredit,
  closeSale,
  createSaleFromAppointment,
  getClientCredits,
  getInventory,
  getSale,
  getSaleAccounts,
  getServices,
  listSales,
  removeSaleItem,
  updateSale,
  type ClientCredit,
  type InventoryItem,
  type Me,
  type Sale,
  type SaleAccount,
  type SalePaymentMethod,
  type Service,
} from "../api";
import { friendlyApiError } from "../errors";
import { accountTypeLabel } from "../finance";
import {
  formatDateLabel,
  formatIsoDate,
  formatPrice,
  formatTime,
  shiftDate,
  todayInTenant,
} from "../format";
import { useI18n } from "../I18nProvider";
import { interpolate } from "../i18n";
import { normalizeMoneyInput } from "../money";
import {
  paymentMethodLabel,
  SALE_PAYMENT_METHODS,
  saleStatusLabel,
  saleStatusTone,
} from "../sales";
import { canAccessSales } from "../tabs";
import { useTheme } from "../ThemeProvider";

export function ComandaScreen({
  me,
  initialAppointmentId,
  onInitialAppointmentHandled,
}: {
  me: Me;
  initialAppointmentId?: string | null;
  onInitialAppointmentHandled?: () => void;
}) {
  const { colors, ui } = useTheme();
  const { t, locale } = useI18n();
  const [date, setDate] = useState(todayInTenant());
  const [sales, setSales] = useState<Sale[]>([]);
  const [sale, setSale] = useState<Sale | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [products, setProducts] = useState<InventoryItem[]>([]);
  const [accounts, setAccounts] = useState<SaleAccount[]>([]);
  const [credits, setCredits] = useState<ClientCredit[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [opening, setOpening] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [discountInput, setDiscountInput] = useState("");
  const [selectedCreditId, setSelectedCreditId] = useState<string | null>(null);
  const [creditAmount, setCreditAmount] = useState("");
  const [paymentMethod, setPaymentMethod] =
    useState<SalePaymentMethod | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [notes, setNotes] = useState("");

  const allowed = canAccessSales(me);
  const availableCredits = useMemo(
    () => credits.filter((credit) => credit.is_available),
    [credits],
  );

  const loadSupport = useCallback(async (nextSale: Sale) => {
    try {
      const [serviceList, productList, accountList, creditList] =
        await Promise.all([
          getServices(),
          getInventory(),
          getSaleAccounts(),
          getClientCredits(nextSale.client_id),
        ]);
      setServices(serviceList.filter((item) => item.is_active));
      setProducts(
        productList.filter(
          (item) => item.is_active && item.kind === "PRODUCT",
        ),
      );
      setAccounts(accountList);
      setCredits(creditList);
      setAccountId((current) => current ?? accountList[0]?.id ?? null);
    } catch (err) {
      setError(
        friendlyApiError(
          err,
          t(
            "comanda.loadSupportError",
            "Comanda aberta, mas não foi possível carregar catálogo, créditos e contas.",
          ),
        ),
      );
    }
  }, [t]);

  const loadSales = useCallback(
    async (isRefresh = false) => {
      if (!allowed) return;
      if (isRefresh) setRefreshing(true);
      try {
        const data = await listSales(date, date);
        setSales(data);
        setError(null);
      } catch (err) {
        setError(
          friendlyApiError(
            err,
            t("comanda.loadError", "Falha ao carregar comandas."),
            {
              403: t(
                "comanda.restricted",
                "A comanda é restrita a gestores (OWNER/ADMIN).",
              ),
            },
          ),
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [allowed, date, t],
  );

  useEffect(() => {
    // Carga da lista do dia quando nenhuma comanda está aberta.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!sale) void loadSales();
  }, [loadSales, sale]);

  useEffect(() => {
    if (!allowed || !initialAppointmentId) return;
    let active = true;
    /* eslint-disable react-hooks/set-state-in-effect */
    setOpening(true);
    setError(null);
    setNotice(null);
    /* eslint-enable react-hooks/set-state-in-effect */
    createSaleFromAppointment(initialAppointmentId)
      .then(async (data) => {
        if (!active) return;
        setSale(data);
        setDiscountInput(data.discount);
        await loadSupport(data);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          friendlyApiError(
            err,
            t(
              "comanda.openFromAppointmentError",
              "Falha ao abrir comanda do agendamento.",
            ),
            {
              404: t(
                "comanda.appointmentNotFound",
                "Agendamento não encontrado.",
              ),
              403: t("common.accessDenied", "Acesso negado."),
            },
          ),
        );
      })
      .finally(() => {
        if (!active) return;
        setOpening(false);
        onInitialAppointmentHandled?.();
      });
    return () => {
      active = false;
    };
  }, [
    allowed,
    initialAppointmentId,
    loadSupport,
    onInitialAppointmentHandled,
    t,
  ]);

  async function openSale(item: Sale) {
    setOpening(true);
    setError(null);
    setNotice(null);
    try {
      const fresh = await getSale(item.id);
      setSale(fresh);
      setDiscountInput(fresh.discount);
      setPaymentMethod(fresh.payment_method);
      setAccountId(fresh.account_id);
      setNotes(fresh.notes ?? "");
      await loadSupport(fresh);
    } catch (err) {
      setError(
        friendlyApiError(err, t("comanda.openError", "Falha ao abrir comanda.")),
      );
    } finally {
      setOpening(false);
    }
  }

  async function runSaleAction(
    key: string,
    action: () => Promise<Sale>,
    successMessage?: string,
  ) {
    setBusyKey(key);
    setError(null);
    setNotice(null);
    try {
      const updated = await action();
      setSale(updated);
      if (successMessage) setNotice(successMessage);
    } catch (err) {
      setError(
        friendlyApiError(
          err,
          t("comanda.updateError", "Não foi possível atualizar a comanda."),
        ),
      );
    } finally {
      setBusyKey(null);
    }
  }

  async function handleApplyCredit() {
    if (!sale) return;
    if (!selectedCreditId) {
      setError(t("comanda.selectCredit", "Selecione um crédito disponível."));
      return;
    }
    const amount = normalizeMoneyInput(creditAmount);
    if (!amount) {
      setError(
        t(
          "comanda.invalidCreditAmount",
          "Informe um valor de crédito válido e maior que zero.",
        ),
      );
      return;
    }
    setBusyKey("credit");
    setError(null);
    setNotice(null);
    try {
      const updated = await applySaleCredit(sale.id, {
        credit_id: selectedCreditId,
        amount,
      });
      setSale(updated);
      setCredits(await getClientCredits(sale.client_id));
      setSelectedCreditId(null);
      setCreditAmount("");
      setNotice(t("comanda.creditApplied", "Crédito aplicado na comanda."));
    } catch (err) {
      setError(
        friendlyApiError(
          err,
          t("comanda.applyCreditError", "Não foi possível aplicar o crédito."),
        ),
      );
    } finally {
      setBusyKey(null);
    }
  }

  async function handleDiscount() {
    if (!sale) return;
    const discount = normalizeMoneyInput(discountInput, { allowZero: true });
    if (discount === null) {
      setError(
        t("comanda.invalidDiscount", "Informe um desconto válido (ex.: 15,00)."),
      );
      return;
    }
    await runSaleAction(
      "discount",
      () => updateSale(sale.id, { discount }),
      t("comanda.discountUpdated", "Desconto atualizado."),
    );
  }

  async function handleCloseSale() {
    if (!sale) return;
    if (!paymentMethod || !accountId) {
      setError(
        t(
          "comanda.closeValidation",
          "Escolha a forma de pagamento e a conta de destino.",
        ),
      );
      return;
    }
    await runSaleAction(
      "close",
      () =>
        closeSale(sale.id, {
          payment_method: paymentMethod,
          account_id: accountId,
          notes: notes.trim() || null,
        }),
      t(
        "comanda.closedNotice",
        "Comanda fechada e lançada no financeiro.",
      ),
    );
  }

  function backToList() {
    setSale(null);
    setError(null);
    setNotice(null);
    setDiscountInput("");
    setSelectedCreditId(null);
    setCreditAmount("");
    setPaymentMethod(null);
  }

  if (!allowed) {
    return (
      <View style={[ui.screen, { padding: 18 }]}>
        <Text style={ui.title}>{t("comanda.title", "Comanda digital")}</Text>
        <Text style={[ui.empty, { marginTop: 12 }]}>
          {t(
            "comanda.restricted",
            "A comanda é restrita a gestores (OWNER/ADMIN).",
          )}
        </Text>
      </View>
    );
  }

  if (sale) {
    const tone = saleStatusTone(sale.status, colors);
    const isOpen = sale.status === "OPEN";
    return (
      <ScrollView style={ui.screen} contentContainerStyle={ui.scroll}>
        <Pressable onPress={backToList} style={{ marginBottom: 12 }}>
          <Text
            style={{
              color: colors.primaryText,
              fontSize: 13,
              fontWeight: "700",
            }}
          >
            {t("comanda.backToList", "← Voltar às comandas")}
          </Text>
        </Pressable>

        <View style={ui.header}>
          <View style={{ flex: 1 }}>
            <Text style={ui.title}>{t("comanda.saleTitle", "Comanda")}</Text>
            <Text style={ui.subtitle}>
              {sale.client_name}
              {sale.collaborator_name ? ` · ${sale.collaborator_name}` : ""}
            </Text>
          </View>
          <Text
            style={{
              backgroundColor: tone.background,
              color: tone.color,
              borderRadius: 999,
              paddingHorizontal: 10,
              paddingVertical: 4,
              fontSize: 10,
              fontWeight: "700",
            }}
          >
            {saleStatusLabel(sale.status, locale)}
          </Text>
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

        <Text style={ui.sectionTitle}>{t("comanda.items", "Itens")}</Text>
        {sale.items.length === 0 ? (
          <Text style={[ui.empty, { marginBottom: 12 }]}>
            {t("comanda.emptyItems", "Nenhum item na comanda.")}
          </Text>
        ) : (
          sale.items.map((item) => (
            <View key={item.id} style={ui.card}>
              <View style={ui.spaceBetween}>
                <View style={{ flex: 1 }}>
                  <Text
                    style={{
                      color: colors.text,
                      fontSize: 13,
                      fontWeight: "700",
                    }}
                  >
                    {item.description}
                  </Text>
                  <Text style={{ color: colors.muted, fontSize: 11, marginTop: 2 }}>
                    {item.quantity} × {formatPrice(item.unit_price)}
                  </Text>
                </View>
                <View style={{ alignItems: "flex-end", gap: 4 }}>
                  <Text
                    style={{
                      color: colors.text,
                      fontSize: 13,
                      fontWeight: "700",
                    }}
                  >
                    {formatPrice(item.total)}
                  </Text>
                  {isOpen ? (
                    <Pressable
                      disabled={busyKey !== null}
                      onPress={() =>
                        void runSaleAction(`remove-${item.id}`, () =>
                          removeSaleItem(sale.id, item.id),
                        )
                      }
                    >
                      <Text style={{ color: colors.danger, fontSize: 11 }}>
                        {t("comanda.remove", "Remover")}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            </View>
          ))
        )}

        <View style={ui.card}>
          <View style={ui.spaceBetween}>
            <Text style={{ color: colors.muted, fontSize: 12 }}>
              {t("comanda.subtotal", "Subtotal")}
            </Text>
            <Text style={{ color: colors.text, fontSize: 12 }}>
              {formatPrice(sale.subtotal)}
            </Text>
          </View>
          <View style={[ui.spaceBetween, { marginTop: 6 }]}>
            <Text style={{ color: colors.muted, fontSize: 12 }}>
              {t("comanda.discount", "Desconto")}
            </Text>
            <Text style={{ color: colors.text, fontSize: 12 }}>
              − {formatPrice(sale.discount)}
            </Text>
          </View>
          <View style={[ui.spaceBetween, { marginTop: 6 }]}>
            <Text style={{ color: colors.muted, fontSize: 12 }}>
              {t("comanda.credit", "Crédito")}
            </Text>
            <Text style={{ color: colors.text, fontSize: 12 }}>
              − {formatPrice(sale.credit_amount)}
            </Text>
          </View>
          <View
            style={[
              ui.spaceBetween,
              {
                marginTop: 10,
                paddingTop: 10,
                borderTopColor: colors.divider,
                borderTopWidth: 1,
              },
            ]}
          >
            <Text style={{ color: colors.text, fontSize: 14, fontWeight: "700" }}>
              {t("comanda.total", "Total")}
            </Text>
            <Text
              style={{
                color: colors.primaryText,
                fontSize: 18,
                fontWeight: "800",
              }}
            >
              {formatPrice(sale.total)}
            </Text>
          </View>
        </View>

        {isOpen ? (
          <>
            <Text style={ui.sectionTitle}>
              {t("comanda.addService", "Adicionar serviço")}
            </Text>
            {services.length === 0 ? (
              <Text style={[ui.empty, { marginBottom: 12 }]}>
                {t("comanda.noServices", "Nenhum serviço ativo no catálogo.")}
              </Text>
            ) : (
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  gap: 8,
                  marginBottom: 14,
                }}
              >
                {services.map((service) => {
                  const busy = busyKey === `service-${service.id}`;
                  return (
                    <Pressable
                      key={service.id}
                      disabled={busyKey !== null}
                      onPress={() =>
                        void runSaleAction(`service-${service.id}`, () =>
                          addSaleItem(sale.id, {
                            service_id: service.id,
                            category: "SERVICE",
                            quantity: 1,
                          }),
                        )
                      }
                      style={[
                        ui.buttonGhost,
                        { borderColor: colors.primaryBorder },
                        busyKey !== null ? ui.buttonDisabled : null,
                      ]}
                    >
                      <Text
                        style={[ui.buttonGhostText, { color: colors.primaryText }]}
                      >
                        {busy
                          ? t("comanda.adding", "Adicionando…")
                          : `${service.name} · ${formatPrice(service.price)}`}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}

            <Text style={ui.sectionTitle}>
              {t("comanda.addProduct", "Adicionar produto")}
            </Text>
            {products.length === 0 ? (
              <Text style={[ui.empty, { marginBottom: 14 }]}>
                {t(
                  "comanda.noProducts",
                  "Nenhum produto vendável ativo no estoque.",
                )}
              </Text>
            ) : (
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  gap: 8,
                  marginBottom: 14,
                }}
              >
                {products.map((product) => {
                  const busy = busyKey === `product-${product.id}`;
                  return (
                    <Pressable
                      key={product.id}
                      disabled={busyKey !== null}
                      onPress={() =>
                        void runSaleAction(`product-${product.id}`, () =>
                          addSaleItem(sale.id, {
                            inventory_item_id: product.id,
                            category: "PRODUCT",
                            quantity: 1,
                          }),
                        )
                      }
                      style={[
                        ui.buttonGhost,
                        { borderColor: colors.primaryBorder },
                        busyKey !== null ? ui.buttonDisabled : null,
                      ]}
                    >
                      <Text
                        style={[ui.buttonGhostText, { color: colors.primaryText }]}
                      >
                        {busy
                          ? t("comanda.adding", "Adicionando…")
                          : `${product.name} · ${formatPrice(product.sale_price)}`}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}

            <View style={ui.card}>
              <Text style={ui.sectionTitle}>
                {t("comanda.discount", "Desconto")}
              </Text>
              <TextInput
                style={ui.input}
                value={discountInput}
                onChangeText={setDiscountInput}
                keyboardType="decimal-pad"
                placeholder={t("common.moneyPlaceholder", "0,00")}
                placeholderTextColor={colors.placeholder}
              />
              <Pressable
                disabled={busyKey !== null}
                onPress={() => void handleDiscount()}
                style={[
                  ui.buttonGhost,
                  busyKey !== null ? ui.buttonDisabled : null,
                ]}
              >
                <Text style={ui.buttonGhostText}>
                  {busyKey === "discount"
                    ? t("common.saving", "Salvando…")
                    : t("comanda.applyDiscount", "Aplicar desconto")}
                </Text>
              </Pressable>
            </View>

            <View style={ui.card}>
              <Text style={ui.sectionTitle}>
                {t("comanda.clientCredit", "Crédito do cliente")}
              </Text>
              {availableCredits.length === 0 ? (
                <Text style={ui.empty}>
                  {t(
                    "comanda.noCredits",
                    "Nenhum crédito disponível para este cliente.",
                  )}
                </Text>
              ) : (
                <>
                  <View
                    style={{
                      flexDirection: "row",
                      flexWrap: "wrap",
                      gap: 8,
                      marginBottom: 10,
                    }}
                  >
                    {availableCredits.map((credit) => {
                      const selected = selectedCreditId === credit.id;
                      return (
                        <Pressable
                          key={credit.id}
                          onPress={() => {
                            setSelectedCreditId(credit.id);
                            setCreditAmount(credit.remaining_amount);
                          }}
                          style={{
                            borderColor: selected
                              ? colors.primary
                              : colors.border,
                            borderWidth: 1,
                            borderRadius: 10,
                            paddingHorizontal: 10,
                            paddingVertical: 8,
                            backgroundColor: selected
                              ? colors.primarySoft
                              : colors.surfaceAlt,
                          }}
                        >
                          <Text
                            style={{
                              color: selected ? colors.primaryText : colors.text,
                              fontSize: 11,
                              fontWeight: "700",
                            }}
                          >
                            {credit.reason} · {formatPrice(credit.remaining_amount)}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <Text style={ui.label}>
                    {t("comanda.creditAmount", "Valor do crédito")}
                  </Text>
                  <TextInput
                    style={ui.input}
                    value={creditAmount}
                    onChangeText={setCreditAmount}
                    keyboardType="decimal-pad"
                    placeholder={t("common.moneyPlaceholder", "0,00")}
                    placeholderTextColor={colors.placeholder}
                  />
                  <Pressable
                    disabled={busyKey !== null}
                    onPress={() => void handleApplyCredit()}
                    style={[
                      ui.buttonGhost,
                      busyKey !== null ? ui.buttonDisabled : null,
                    ]}
                  >
                    <Text style={ui.buttonGhostText}>
                      {busyKey === "credit"
                        ? t("comanda.applyingCredit", "Aplicando…")
                        : t("comanda.applyCredit", "Aplicar crédito")}
                    </Text>
                  </Pressable>
                </>
              )}
            </View>

            <View style={ui.card}>
              <Text style={ui.sectionTitle}>
                {t("comanda.closeTitle", "Fechar comanda")}
              </Text>
              <Text style={ui.label}>
                {t("comanda.paymentMethod", "Forma de pagamento")}
              </Text>
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  gap: 8,
                  marginBottom: 12,
                }}
              >
                {SALE_PAYMENT_METHODS.map((method) => {
                  const selected = paymentMethod === method;
                  return (
                    <Pressable
                      key={method}
                      onPress={() => setPaymentMethod(method)}
                      style={[
                        ui.buttonGhost,
                        {
                          borderColor: selected
                            ? colors.primary
                            : colors.border,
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
                        {paymentMethodLabel(method, locale)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={ui.label}>
                {t("comanda.account", "Conta / caixa")}
              </Text>
              {accounts.length === 0 ? (
                <Text style={[ui.empty, { marginBottom: 12 }]}>
                  {t(
                    "comanda.noAccounts",
                    "Cadastre uma conta/caixa no financeiro para fechar a comanda.",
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
                  {accounts.map((account) => {
                    const selected = accountId === account.id;
                    return (
                      <Pressable
                        key={account.id}
                        onPress={() => setAccountId(account.id)}
                        style={[
                          ui.buttonGhost,
                          {
                            borderColor: selected
                              ? colors.primary
                              : colors.border,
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
                          {account.name} · {accountTypeLabel(account.type, locale)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}

              <Text style={ui.label}>
                {t("comanda.notesLabel", "Observações (opcional)")}
              </Text>
              <TextInput
                style={[ui.input, { minHeight: 64, textAlignVertical: "top" }]}
                value={notes}
                onChangeText={setNotes}
                multiline
                placeholder={t(
                  "comanda.notesPlaceholder",
                  "Ex.: pagamento dividido",
                )}
                placeholderTextColor={colors.placeholder}
              />
              <Pressable
                disabled={busyKey !== null}
                onPress={() => void handleCloseSale()}
                style={[
                  ui.button,
                  busyKey !== null ? ui.buttonDisabled : null,
                ]}
              >
                <Text style={ui.buttonText}>
                  {busyKey === "close"
                    ? t("comanda.closing", "Fechando…")
                    : interpolate(
                        t("comanda.closeWithTotal", "Fechar comanda · {total}"),
                        { total: formatPrice(sale.total) },
                      )}
                </Text>
              </Pressable>
            </View>
          </>
        ) : (
          <View style={ui.card}>
            <Text style={{ color: colors.text, fontSize: 13, fontWeight: "700" }}>
              {interpolate(
                t("comanda.statusLine", "Comanda {status}"),
                {
                  status: saleStatusLabel(sale.status, locale).toLowerCase(),
                },
              )}
            </Text>
            {sale.closed_at ? (
              <Text style={{ color: colors.muted, fontSize: 11, marginTop: 4 }}>
                {interpolate(
                  t(
                    "comanda.closedAt",
                    "Fechada em {date} às {time}",
                  ),
                  {
                    date: formatIsoDate(sale.closed_at),
                    time: formatTime(sale.closed_at),
                  },
                )}
                {sale.payment_method
                  ? ` · ${paymentMethodLabel(sale.payment_method, locale)}`
                  : ""}
              </Text>
            ) : null}
            {sale.notes ? (
              <Text style={{ color: colors.muted, fontSize: 12, marginTop: 6 }}>
                {sale.notes}
              </Text>
            ) : null}
          </View>
        )}
      </ScrollView>
    );
  }

  return (
    <View style={ui.screen}>
      <ScrollView
        contentContainerStyle={ui.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadSales(true)}
            tintColor={colors.primaryText}
          />
        }
      >
        <View style={ui.header}>
          <View style={{ flex: 1 }}>
            <Text style={ui.title}>
              {t("comanda.title", "Comanda digital")}
            </Text>
            <Text style={ui.subtitle}>
              {t(
                "comanda.subtitle",
                "Abra a comanda a partir da Agenda ou retome uma comanda do dia.",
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
            onPress={() => {
              setLoading(true);
              setDate(shiftDate(date, -1));
            }}
          >
            <Text style={ui.buttonGhostText}>←</Text>
          </Pressable>
          <Pressable
            style={[ui.buttonGhost, { flex: 1 }]}
            onPress={() => {
              setLoading(true);
              setDate(todayInTenant());
            }}
          >
            <Text style={ui.buttonGhostText}>{formatDateLabel(date)}</Text>
          </Pressable>
          <Pressable
            style={ui.buttonGhost}
            onPress={() => {
              setLoading(true);
              setDate(shiftDate(date, 1));
            }}
          >
            <Text style={ui.buttonGhostText}>→</Text>
          </Pressable>
        </View>

        {error ? <Text style={ui.error}>{error}</Text> : null}

        {opening || loading ? (
          <ActivityIndicator
            style={{ marginVertical: 24 }}
            color={colors.primaryText}
          />
        ) : sales.length === 0 ? (
          <Text style={ui.empty}>
            {t(
              "comanda.emptyList",
              "Nenhuma comanda neste dia. Vá em Agenda, escolha um agendamento e toque em “Comanda” para abrir.",
            )}
          </Text>
        ) : (
          sales.map((item) => {
            const tone = saleStatusTone(item.status, colors);
            return (
              <Pressable
                key={item.id}
                onPress={() => void openSale(item)}
                style={ui.card}
              >
                <View style={ui.spaceBetween}>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        color: colors.text,
                        fontSize: 14,
                        fontWeight: "700",
                      }}
                    >
                      {item.client_name}
                    </Text>
                    <Text style={{ color: colors.muted, fontSize: 11, marginTop: 2 }}>
                      {interpolate(
                        t(
                          "comanda.dateItems",
                          "{date} · {count} item(ns)",
                        ),
                        {
                          date: formatIsoDate(item.created_at),
                          count: item.items.length,
                        },
                      )}
                    </Text>
                  </View>
                  <View style={{ alignItems: "flex-end", gap: 4 }}>
                    <Text
                      style={{
                        color: colors.text,
                        fontSize: 14,
                        fontWeight: "800",
                      }}
                    >
                      {formatPrice(item.total)}
                    </Text>
                    <Text
                      style={{
                        backgroundColor: tone.background,
                        color: tone.color,
                        borderRadius: 999,
                        paddingHorizontal: 8,
                        paddingVertical: 2,
                        fontSize: 9,
                        fontWeight: "700",
                      }}
                    >
                      {saleStatusLabel(item.status, locale)}
                    </Text>
                  </View>
                </View>
              </Pressable>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

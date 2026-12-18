"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { AppShell } from "@/components/app-shell";
import { InfoHint } from "@/components/info-hint";
import { useI18n } from "@/components/i18n-provider";
import {
  ApiError,
  deleteCommissionRule,
  getCommissionRules,
  getInventory,
  getMe,
  getServices,
  getTenantSettings,
  getUsers,
  updateTenantSettings,
  upsertCommissionRule,
  type CommissionRule,
  type CommissionTargetType,
  type InventoryItem,
  type Me,
  type Service,
  type TenantSettings,
  type UserSummary,
} from "@/lib/api";
import { formatPrice } from "@/lib/public";

type OverrideState = {
  percentage: string;
  base: "GROSS" | "NET";
  ruleId: string | null;
};

type Item = {
  id: string;
  name: string;
  price: string;
  cost: string;
  commission: string;
};

function targetId(rule: CommissionRule): string | null {
  return rule.service_id ?? rule.inventory_item_id;
}

type Translate = (
  key: string,
  vars?: Record<string, string | number>,
  fallback?: string,
) => string;

function baseLabel(base: string, t: Translate): string {
  return base === "GROSS" ? t("commission.gross") : t("commission.net");
}

function itemCommissionLabel(
  percentage: string | null,
  base: string,
  t: Translate,
): string {
  if (!percentage) return "—";
  return `${percentage}% · ${baseLabel(base, t)}`;
}

function commissionDefaultLabel(user: UserSummary, t: Translate): string {
  const products = `${t("commission.products")}: ${
    user.can_earn_product_commission ? t("commission.yes") : t("commission.no")
  }`;
  if (!user.commission_percentage) {
    return `${t("commission.noDefault")} (${products})`;
  }
  return `${user.commission_percentage}% · ${baseLabel(
    user.commission_base,
    t,
  )} · ${products}`;
}

export default function CommissionRulesPage() {
  const { t } = useI18n();
  const tRef = useRef(t);
  const [me, setMe] = useState<Me | null>(null);
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [products, setProducts] = useState<InventoryItem[]>([]);
  const [settings, setSettings] = useState<TenantSettings | null>(null);
  const [selectedUserId, setSelectedUserId] = useState("");
  const [targetType, setTargetType] = useState<CommissionTargetType>("SERVICE");
  const [rules, setRules] = useState<CommissionRule[]>([]);
  const [overrides, setOverrides] = useState<Record<string, OverrideState>>({});
  const [companyPercentage, setCompanyPercentage] = useState("");
  const [companyBase, setCompanyBase] = useState<"GROSS" | "NET">("GROSS");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const isManager = me?.role === "OWNER" || me?.role === "ADMIN";

  const items: Item[] = useMemo(() => {
    if (targetType === "SERVICE") {
      return services.map((service) => ({
        id: service.id,
        name: service.name,
        price: service.price,
        cost: service.cost,
        commission: itemCommissionLabel(
          service.commission_percentage,
          service.commission_base,
          t,
        ),
      }));
    }
    return products.map((product) => ({
      id: product.id,
      name: product.name,
      price: product.sale_price,
      cost: product.unit_cost,
      commission: itemCommissionLabel(
        product.commission_percentage,
        product.commission_base,
        t,
      ),
    }));
  }, [products, services, targetType, t]);

  useEffect(() => {
    tRef.current = t;
  }, [t]);

  const selectedUser = users.find((user) => user.id === selectedUserId) ?? null;

  const loadRules = useCallback(async () => {
    if (!selectedUserId) {
      setRules([]);
      return;
    }
    setRules(
      await getCommissionRules({
        user_id: selectedUserId,
        target_type: targetType,
      }),
    );
  }, [selectedUserId, targetType]);

  useEffect(() => {
    let active = true;
    Promise.all([
      getMe(),
      getUsers(),
      getServices(),
      getInventory(),
      getTenantSettings(),
    ])
      .then(([user, team, serviceList, productList, tenantSettings]) => {
        if (!active) return;
        setMe(user);
        setUsers(team);
        setServices(serviceList);
        setProducts(productList);
        setSettings(tenantSettings);
        setCompanyPercentage(tenantSettings.default_commission_percentage ?? "");
        setCompanyBase(tenantSettings.default_commission_base);
        setSelectedUserId(
          team.find((member) => member.role === "COLLABORATOR")?.id ??
            team[0]?.id ??
            "",
        );
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof ApiError
              ? err.message
              : tRef.current("commissions.rulesLoadError"),
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!isManager) return;
    loadRules().catch((err) => {
      setError(
        err instanceof ApiError
          ? err.message
          : tRef.current("commissions.rulesLoadError"),
      );
    });
  }, [isManager, loadRules]);

  useEffect(() => {
    const byTarget = new Map(
      rules.map((rule) => [targetId(rule), rule] as const),
    );
    const next: Record<string, OverrideState> = {};
    for (const item of items) {
      const rule = byTarget.get(item.id);
      next[item.id] = {
        percentage: rule?.percentage ?? "",
        base: rule?.base ?? "GROSS",
        ruleId: rule?.id ?? null,
      };
    }
    setOverrides(next);
  }, [items, rules]);

  function updateOverride(
    itemId: string,
    field: "percentage" | "base",
    value: string,
  ) {
    setOverrides((current) => ({
      ...current,
      [itemId]: {
        ...(current[itemId] ?? {
          percentage: "",
          base: "GROSS",
          ruleId: null,
        }),
        [field]: value,
      },
    }));
  }

  async function handleSaveRules() {
    if (!selectedUserId) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      for (const item of items) {
        const state = overrides[item.id];
        if (!state) continue;
        const percentage = state.percentage.trim();
        if (!percentage) {
          if (state.ruleId) await deleteCommissionRule(state.ruleId);
          continue;
        }
        await upsertCommissionRule({
          target_type: targetType,
          service_id: targetType === "SERVICE" ? item.id : null,
          inventory_item_id: targetType === "PRODUCT" ? item.id : null,
          user_id: selectedUserId,
          percentage,
          base: state.base,
          is_active: true,
        });
      }
      await loadRules();
      setNotice(t("commissions.savedRules"));
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : t("commissions.rulesError"),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveCompany() {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await updateTenantSettings({
        default_commission_percentage: companyPercentage.trim() || null,
        default_commission_base: companyBase,
      });
      setSettings(saved);
      setNotice(t("commissions.savedCompany"));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("commissions.companyError"),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppShell>
      <div className="page">
        <header className="page-header">
          <div>
            <h1>{t("commissions.title")}</h1>
            <p>{t("commissions.subtitle")}</p>
          </div>
        </header>

        {error ? <p className="error">{error}</p> : null}
        {notice ? <p className="public-notice">{notice}</p> : null}

        {!isManager && !loading ? (
          <p className="error">{t("settings.restricted")}</p>
        ) : null}

        {loading ? (
          <p className="table-empty">{t("common.loading")}</p>
        ) : isManager ? (
          <>
            <section className="panel">
              <div className="panel-title">
                <div>
                  <h2>{t("commissions.companyTitle")}</h2>
                  <span className="muted-small">
                    {t("commissions.companySubtitle")}
                  </span>
                </div>
              </div>
              <div className="form-grid">
                <div className="field">
                  <div className="field-label-row">
                    <label htmlFor="company-commission-percentage">
                      {t("commissions.percent")}
                    </label>
                    <InfoHint
                      text={t("commissions.companyPercentHint")}
                      label={t("commissions.companyTitle")}
                    />
                  </div>
                  <input
                    id="company-commission-percentage"
                    value={companyPercentage}
                    onChange={(event) =>
                      setCompanyPercentage(event.target.value)
                    }
                    inputMode="decimal"
                    placeholder="Ex.: 30.00"
                  />
                </div>
                <div className="field">
                  <div className="field-label-row">
                    <label htmlFor="company-commission-base">
                      {t("commissions.base")}
                    </label>
                    <InfoHint
                      text={t("commissions.baseHint")}
                      label={t("commissions.base")}
                    />
                  </div>
                  <select
                    id="company-commission-base"
                    value={companyBase}
                    onChange={(event) =>
                      setCompanyBase(event.target.value as "GROSS" | "NET")
                    }
                  >
                    <option value="GROSS">{t("commissions.gross")}</option>
                    <option value="NET">{t("commissions.net")}</option>
                  </select>
                </div>
              </div>
              <div className="form-actions">
                <button
                  className="button"
                  type="button"
                  onClick={() => void handleSaveCompany()}
                  disabled={saving}
                >
                  {saving ? t("common.saving") : t("commissions.saveCompany")}
                </button>
              </div>
            </section>

            <section className="panel">
              <div className="panel-title">
                <div>
                  <h2>{t("commissions.overrideTitle")}</h2>
                  <span className="muted-small">
                    {t("commissions.overrideSubtitle")}{" "}
                    {selectedUser
                      ? commissionDefaultLabel(selectedUser, t)
                      : t("commissions.selectProfessional")}
                    .
                  </span>
                </div>
              </div>

              <div className="form-grid">
                <div className="field">
                  <div className="field-label-row">
                    <label htmlFor="commission-user">
                      {t("commissions.professional")}
                    </label>
                    <InfoHint
                      text={t("commissions.professionalHint")}
                      label={t("commissions.professional")}
                    />
                  </div>
                  <select
                    id="commission-user"
                    value={selectedUserId}
                    onChange={(event) => setSelectedUserId(event.target.value)}
                  >
                    {users.map((user) => (
                      <option key={user.id} value={user.id}>
                        {user.full_name} ({user.role})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <div className="field-label-row">
                    <span className="field-label">
                      {t("commissions.type")}
                    </span>
                    <InfoHint
                      text={t("commissions.typeHint")}
                      label={t("commissions.type")}
                    />
                  </div>
                  <div
                    className="segmented-control"
                    role="group"
                    aria-label="Tipo de item para a regra de comissão"
                  >
                    <button
                      className={`segment-button ${
                        targetType === "SERVICE" ? "active" : ""
                      }`}
                      type="button"
                      aria-pressed={targetType === "SERVICE"}
                      onClick={() => setTargetType("SERVICE")}
                    >
                      {t("commissions.services")}
                    </button>
                    <button
                      className={`segment-button ${
                        targetType === "PRODUCT" ? "active" : ""
                      }`}
                      type="button"
                      aria-pressed={targetType === "PRODUCT"}
                      onClick={() => setTargetType("PRODUCT")}
                    >
                      {t("commissions.products")}
                    </button>
                  </div>
                </div>
              </div>

              <div className="commission-override-help">
                {t("commissions.overrideHelp")}
              </div>

              {items.length === 0 ? (
                <p className="table-empty">
                  {targetType === "SERVICE"
                    ? t("commissions.noServices")
                    : t("commissions.noProducts")}
                </p>
              ) : (
                <div className="table-wrap">
                  <table className="data-table commission-table">
                    <thead>
                      <tr>
                        <th>{t("commissions.item")}</th>
                        <th>{t("commissions.value")}</th>
                        <th>{t("commissions.cost")}</th>
                        <th>{t("commissions.itemDefault")}</th>
                        <th>
                          {t("commissions.override")}
                          <InfoHint
                            text={t("commissions.overrideHint")}
                            label={t("commissions.override")}
                          />
                        </th>
                        <th>
                          {t("commissions.overrideBase")}
                          <InfoHint
                            text={t("commissions.overrideBaseHint")}
                            label={t("commissions.overrideBase")}
                          />
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((item) => {
                        const state = overrides[item.id];
                        return (
                          <tr key={item.id}>
                            <td>
                              <strong>{item.name}</strong>
                            </td>
                            <td className="price-cell">
                              {formatPrice(item.price)}
                            </td>
                            <td className="price-cell">
                              {formatPrice(item.cost)}
                            </td>
                            <td>{item.commission}</td>
                            <td>
                              <div className="commission-override-input">
                                <input
                                  aria-label={`Percentual de override de ${item.name}`}
                                  value={state?.percentage ?? ""}
                                  onChange={(event) =>
                                    updateOverride(
                                      item.id,
                                      "percentage",
                                      event.target.value.replace(",", "."),
                                    )
                                  }
                                  inputMode="decimal"
                                  placeholder={t("commissions.overridePlaceholder")}
                                />
                                <span>%</span>
                              </div>
                            </td>
                            <td>
                              <select
                                aria-label={`Base do override de ${item.name}`}
                                value={
                                  state?.percentage?.trim()
                                    ? (state?.base ?? "GROSS")
                                    : ""
                                }
                                disabled={!state?.percentage?.trim()}
                                onChange={(event) =>
                                  updateOverride(
                                    item.id,
                                    "base",
                                    event.target.value,
                                  )
                                }
                              >
                                {!state?.percentage?.trim() ? (
                                  <option value="">
                                    {t("commissions.inheritItem")}
                                  </option>
                                ) : null}
                                <option value="GROSS">
                                  {t("commissions.gross")}
                                </option>
                                <option value="NET">
                                  {t("commissions.net")}
                                </option>
                              </select>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="commission-save-row">
                <span className="muted-small">
                  {t("commissions.saveRowHint")}
                </span>
                <button
                  className="button"
                  type="button"
                  onClick={() => void handleSaveRules()}
                  disabled={saving || !selectedUserId}
                >
                  {saving
                    ? t("common.saving")
                    : t("commissions.saveOverrides")}
                </button>
              </div>
            </section>
          </>
        ) : null}
      </div>
    </AppShell>
  );
}

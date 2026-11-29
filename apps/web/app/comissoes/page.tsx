"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { AppShell } from "@/components/app-shell";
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

function itemCommissionLabel(
  percentage: string | null,
  base: string,
): string {
  if (!percentage) return "—";
  return `${percentage}% · ${base}`;
}

function commissionDefaultLabel(user: UserSummary): string {
  const products = `produtos: ${
    user.can_earn_product_commission ? "sim" : "não"
  }`;
  if (!user.commission_percentage) {
    return `sem padrão próprio (${products})`;
  }
  return `${user.commission_percentage}% · ${user.commission_base} · ${products}`;
}

export default function CommissionRulesPage() {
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
        ),
      }));
    }
    return products.map((product) => ({
      id: product.id,
      name: product.name,
      price: product.unit_cost,
      cost: product.unit_cost,
      commission: itemCommissionLabel(
        product.commission_percentage,
        product.commission_base,
      ),
    }));
  }, [products, services, targetType]);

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
              : "Falha ao carregar as regras de comissão.",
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
          : "Falha ao carregar as regras do profissional.",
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
      setNotice("Regras de comissão salvas.");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Falha ao salvar as regras.",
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
      setNotice("Padrão de comissão da empresa salvo.");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Falha ao salvar o padrão da empresa.",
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
            <h1>Regras de comissão</h1>
            <p>
              A regra mais específica vence: override do profissional +
              serviço/produto → padrão do serviço/produto → padrão do
              profissional → padrão da empresa. Os níveis não somam. Produto
              só entra na conta quando o profissional está habilitado para
              comissão de produtos.
            </p>
          </div>
        </header>

        {error ? <p className="error">{error}</p> : null}
        {notice ? <p className="public-notice">{notice}</p> : null}

        {!isManager && !loading ? (
          <p className="error">
            Apenas dono ou administrador pode configurar comissões.
          </p>
        ) : null}

        {loading ? (
          <p className="table-empty">Carregando regras…</p>
        ) : isManager ? (
          <>
            <section className="panel">
              <div className="panel-title">
                <div>
                  <h2>Padrão da empresa</h2>
                  <span className="muted-small">
                    Usado somente quando o profissional não tem padrão próprio
                    nem regra específica.
                  </span>
                </div>
              </div>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="company-commission-percentage">
                    Comissão %
                  </label>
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
                  <label htmlFor="company-commission-base">Base</label>
                  <select
                    id="company-commission-base"
                    value={companyBase}
                    onChange={(event) =>
                      setCompanyBase(event.target.value as "GROSS" | "NET")
                    }
                  >
                    <option value="GROSS">Bruto</option>
                    <option value="NET">Líquido (bruto - custo)</option>
                  </select>
                </div>
              </div>
              <button
                className="button"
                type="button"
                onClick={() => void handleSaveCompany()}
                disabled={saving}
              >
                {saving ? "Salvando…" : "Salvar padrão da empresa"}
              </button>
            </section>

            <section className="panel">
              <div className="panel-title">
                <div>
                  <h2>Override por profissional</h2>
                  <span className="muted-small">
                    Deixe em branco para herdar. O padrão do profissional é:{" "}
                    {selectedUser
                      ? commissionDefaultLabel(selectedUser)
                      : "selecione um profissional"}.
                  </span>
                </div>
              </div>

              <div className="form-grid">
                <div className="field">
                  <label htmlFor="commission-user">Profissional</label>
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
                  <label>Tipo</label>
                  <div className="ai-command-actions">
                    <button
                      className={`button ${
                        targetType === "SERVICE" ? "" : "button-ghost"
                      }`}
                      type="button"
                      onClick={() => setTargetType("SERVICE")}
                    >
                      Serviços
                    </button>
                    <button
                      className={`button ${
                        targetType === "PRODUCT" ? "" : "button-ghost"
                      }`}
                      type="button"
                      onClick={() => setTargetType("PRODUCT")}
                    >
                      Produtos
                    </button>
                  </div>
                </div>
              </div>

              {items.length === 0 ? (
                <p className="table-empty">
                  Nenhum {targetType === "SERVICE" ? "serviço" : "produto"}{" "}
                  cadastrado.
                </p>
              ) : (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Item</th>
                        <th>Valor</th>
                        <th>Custo</th>
                        <th>Padrão do item</th>
                        <th>% override</th>
                        <th>Base</th>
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
                              <input
                                aria-label={`Percentual de ${item.name}`}
                                value={state?.percentage ?? ""}
                                onChange={(event) =>
                                  updateOverride(
                                    item.id,
                                    "percentage",
                                    event.target.value,
                                  )
                                }
                                inputMode="decimal"
                                placeholder="herda"
                              />
                            </td>
                            <td>
                              <select
                                aria-label={`Base de ${item.name}`}
                                value={state?.base ?? "GROSS"}
                                onChange={(event) =>
                                  updateOverride(
                                    item.id,
                                    "base",
                                    event.target.value,
                                  )
                                }
                              >
                                <option value="GROSS">Bruto</option>
                                <option value="NET">Líquido</option>
                              </select>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <button
                className="button"
                type="button"
                onClick={() => void handleSaveRules()}
                disabled={saving || !selectedUserId}
              >
                {saving ? "Salvando…" : "Salvar overrides"}
              </button>
            </section>
          </>
        ) : null}
      </div>
    </AppShell>
  );
}

"use client";

import { useRouter } from "next/navigation";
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
  cancelSubscription,
  createClientSubscription,
  createSubscriptionPlan,
  deleteSubscription,
  deleteSubscriptionPlan,
  getClients,
  getMe,
  getServices,
  getSubscriptionPlans,
  getSubscriptions,
  updateSubscriptionPlan,
  type Client,
  type ClientSubscription,
  type Me,
  type Service,
  type SubscriptionPlan,
} from "@/lib/api";
import { formatIsoDate } from "@/lib/agenda";
import { formatPrice } from "@/lib/public";

const STATUS_LABEL_KEY: Record<string, string> = {
  PENDING_PAYMENT: "subs.status.PENDING_PAYMENT",
  ACTIVE: "subs.status.ACTIVE",
  CANCELLED: "subs.status.CANCELLED",
  EXPIRED: "subs.status.EXPIRED",
};

export type SubscriptionSection =
  | "subscribers"
  | "plans"
  | "contract"
  | "new-plan";

const SECTION_META: Record<
  SubscriptionSection,
  { titleKey: string; descriptionKey: string }
> = {
  subscribers: {
    titleKey: "subs.section.subscribers.title",
    descriptionKey: "subs.section.subscribers.description",
  },
  plans: {
    titleKey: "subs.section.plans.title",
    descriptionKey: "subs.section.plans.description",
  },
  contract: {
    titleKey: "subs.section.contract.title",
    descriptionKey: "subs.section.contract.description",
  },
  "new-plan": {
    titleKey: "subs.section.newPlan.title",
    descriptionKey: "subs.section.newPlan.description",
  },
};

export function SubscriptionsDashboard({
  section,
}: {
  section: SubscriptionSection;
}) {
  const router = useRouter();
  const { t } = useI18n();
  const tRef = useRef(t);
  const meta = {
    title: t(SECTION_META[section].titleKey),
    description: t(SECTION_META[section].descriptionKey),
  };
  const [me, setMe] = useState<Me | null>(null);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [subscriptions, setSubscriptions] = useState<ClientSubscription[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [planName, setPlanName] = useState("");
  const [planDescription, setPlanDescription] = useState("");
  const [planPrice, setPlanPrice] = useState("149.90");
  const [planCycle, setPlanCycle] = useState<"MONTHLY" | "QUARTERLY">(
    "MONTHLY",
  );
  const [planServiceId, setPlanServiceId] = useState("");
  const [planUses, setPlanUses] = useState("4");
  const [planInterval, setPlanInterval] = useState("");
  const [contractClientId, setContractClientId] = useState("");
  const [contractPlanId, setContractPlanId] = useState("");
  const [loading, setLoading] = useState(true);
  const [savingPlan, setSavingPlan] = useState(false);
  const [savingContract, setSavingContract] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingPlan, setEditingPlan] = useState<SubscriptionPlan | null>(null);

  const isManager = me?.role === "OWNER" || me?.role === "ADMIN";

  const serviceNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const service of services) map.set(service.id, service.name);
    return map;
  }, [services]);

  const reload = useCallback(async () => {
    const [planData, subscriptionData] = await Promise.all([
      getSubscriptionPlans(),
      getSubscriptions(),
    ]);
    setPlans(planData);
    setSubscriptions(subscriptionData);
  }, []);

  useEffect(() => {
    tRef.current = t;
  }, [t]);

  useEffect(() => {
    let active = true;
    Promise.all([
      getMe(),
      getSubscriptionPlans(),
      getSubscriptions(),
      getClients(),
      getServices(),
    ])
      .then(([user, planData, subscriptionData, clientData, serviceData]) => {
        if (!active) return;
        const activeServices = serviceData.filter(
          (service) => service.is_active,
        );
        const activePlans = planData.filter((plan) => plan.is_active);
        setMe(user);
        setPlans(planData);
        setSubscriptions(subscriptionData);
        setClients(clientData);
        setServices(activeServices);
        if (activeServices.length > 0) {
          setPlanServiceId(activeServices[0].id);
        }
        if (clientData.length > 0) {
          setContractClientId(clientData[0].id);
        }
        if (activePlans.length > 0) {
          setContractPlanId(activePlans[0].id);
        }
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof ApiError
              ? err.message
              : tRef.current("subs.loadError"),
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

  async function handleSavePlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    const wasEditing = Boolean(editingPlan);
    if (!editingPlan && !planServiceId) {
      setError(t("subs.selectServiceBeforePlan"));
      return;
    }
    setSavingPlan(true);
    try {
      if (editingPlan) {
        await updateSubscriptionPlan(editingPlan.id, {
          name: planName.trim(),
          description: planDescription.trim() || null,
          price: planPrice,
          billing_cycle: planCycle,
        });
      } else {
        await createSubscriptionPlan({
          name: planName.trim(),
          description: planDescription.trim() || undefined,
          price: planPrice,
          billing_cycle: planCycle,
          items: [
            {
              service_id: planServiceId,
              uses_per_cycle: Number(planUses),
              min_interval_days:
                planInterval.trim() === "" ? null : Number(planInterval),
            },
          ],
        });
      }
      cancelPlanEdit();
      await reload();
      setNotice(
        wasEditing ? t("subs.planUpdated") : t("subs.planCreated"),
      );
      if (!wasEditing) {
        router.push("/assinaturas/planos");
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("subs.planSaveError"),
      );
    } finally {
      setSavingPlan(false);
    }
  }

  function startPlanEdit(plan: SubscriptionPlan) {
    setEditingPlan(plan);
    setPlanName(plan.name);
    setPlanDescription(plan.description ?? "");
    setPlanPrice(plan.price);
    setPlanCycle(plan.billing_cycle);
    setError(null);
  }

  function cancelPlanEdit() {
    setEditingPlan(null);
    setPlanName("");
    setPlanDescription("");
    setPlanPrice("149.90");
    setPlanCycle("MONTHLY");
    setPlanInterval("");
  }

  async function handleDeletePlan(plan: SubscriptionPlan) {
    if (
      !window.confirm(
        t("subs.confirmDeletePlan", { name: plan.name }),
      )
    ) {
      return;
    }
    setError(null);
    try {
      await deleteSubscriptionPlan(plan.id);
      if (editingPlan?.id === plan.id) cancelPlanEdit();
      await reload();
      setNotice(t("subs.planDeleted"));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("subs.planDeleteError"),
      );
    }
  }

  async function togglePlan(plan: SubscriptionPlan) {
    setError(null);
    try {
      await updateSubscriptionPlan(plan.id, { is_active: !plan.is_active });
      await reload();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("subs.planUpdateError"),
      );
    }
  }

  async function handleContract(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (!contractClientId || !contractPlanId) {
      setError(t("subs.selectClientAndPlan"));
      return;
    }
    setSavingContract(true);
    try {
      await createClientSubscription(contractClientId, contractPlanId);
      await reload();
      setNotice(t("subs.subscriptionActivated"));
      router.push("/assinaturas/assinantes");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("subs.contractError"),
      );
    } finally {
      setSavingContract(false);
    }
  }

  async function handleCancel(subscription: ClientSubscription) {
    if (
      !window.confirm(
        t("subs.confirmCancel", { name: subscription.client_name }),
      )
    ) {
      return;
    }
    setError(null);
    try {
      await cancelSubscription(subscription.id);
      await reload();
      setNotice(t("subs.subscriptionCancelled"));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("subs.cancelError"),
      );
    }
  }

  async function handleDeleteSubscription(subscription: ClientSubscription) {
    if (
      !window.confirm(
        t("subs.confirmDelete", {
          name: subscription.client_name,
        }),
      )
    ) {
      return;
    }
    setError(null);
    try {
      await deleteSubscription(subscription.id);
      await reload();
      setNotice(t("subs.subscriptionDeleted"));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("subs.deleteError"),
      );
    }
  }

  function renderPlanForm() {
    return (
      <section className="panel">
        <div className="panel-title">
          <h2>
            {editingPlan
              ? t("subs.planForm.editTitle")
              : t("subs.planForm.newTitle")}
          </h2>
          {editingPlan ? (
            <button
              className="button button-ghost button-small"
              type="button"
              onClick={cancelPlanEdit}
            >
              {t("subs.planForm.cancelEdit")}
            </button>
          ) : null}
        </div>
        <form onSubmit={handleSavePlan}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="plan-name">{t("subs.planForm.name")}</label>
              <input
                id="plan-name"
                value={planName}
                onChange={(event) => setPlanName(event.target.value)}
                required
                maxLength={255}
              />
            </div>
            <div className="field">
              <label htmlFor="plan-price">
                {t("subs.planForm.price")}
              </label>
              <input
                id="plan-price"
                value={planPrice}
                onChange={(event) => setPlanPrice(event.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="plan-cycle">
                {t("subs.planForm.cycle")}
              </label>
              <select
                id="plan-cycle"
                value={planCycle}
                onChange={(event) =>
                  setPlanCycle(event.target.value as "MONTHLY" | "QUARTERLY")
                }
              >
                <option value="MONTHLY">
                  {t("subs.planForm.cycleMonthly")}
                </option>
                <option value="QUARTERLY">
                  {t("subs.planForm.cycleQuarterly")}
                </option>
              </select>
            </div>
            {!editingPlan ? (
              <>
                <div className="field">
                  <label htmlFor="plan-service">
                    {t("subs.planForm.service")}
                  </label>
                  <select
                    id="plan-service"
                    value={planServiceId}
                    onChange={(event) => setPlanServiceId(event.target.value)}
                    required
                  >
                    <option value="">{t("subs.planForm.select")}</option>
                    {services.map((service) => (
                      <option key={service.id} value={service.id}>
                        {service.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="plan-uses">
                    {t("subs.planForm.uses")}
                  </label>
                  <input
                    id="plan-uses"
                    type="number"
                    min={1}
                    value={planUses}
                    onChange={(event) => setPlanUses(event.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="plan-interval">
                    {t("subs.planForm.interval")}
                  </label>
                  <input
                    id="plan-interval"
                    type="number"
                    min={0}
                    value={planInterval}
                    onChange={(event) => setPlanInterval(event.target.value)}
                    placeholder={t("subs.planForm.optional")}
                  />
                </div>
              </>
            ) : null}
          </div>
          {editingPlan ? (
            <p className="muted-small plan-edit-note">
              {t("subs.planForm.editNote")}
            </p>
          ) : null}
          <div className="field plan-description">
            <label htmlFor="plan-description">
              {t("subs.planForm.description")}
            </label>
            <input
              id="plan-description"
              value={planDescription}
              onChange={(event) => setPlanDescription(event.target.value)}
              maxLength={2000}
            />
          </div>
          <button className="button" type="submit" disabled={savingPlan}>
            {savingPlan
              ? t("subs.planForm.saving")
              : editingPlan
                ? t("subs.planForm.saveChanges")
                : t("subs.planForm.create")}
          </button>
        </form>
      </section>
    );
  }

  if (!isManager && me) {
    return (
      <AppShell>
        <div className="page">
          <p className="error">{t("subs.restricted")}</p>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="page">
        <header className="page-header">
          <div>
            <h1>{meta.title}</h1>
            <p>{meta.description}</p>
          </div>
        </header>

        {error ? <p className="error">{error}</p> : null}
        {notice ? <p className="public-notice">{notice}</p> : null}

        {section === "subscribers" ? (
          <section className="panel subscriptions-panel">
            <div className="panel-title">
              <h2>{t("subs.subscribers.title")}</h2>
              <span className="muted-small">
                {t("subs.subscribers.count", {
                  count: subscriptions.length,
                })}
              </span>
            </div>
          {loading ? (
            <p className="table-empty">
              {t("subs.subscribers.loading")}
            </p>
          ) : subscriptions.length === 0 ? (
            <p className="table-empty">{t("subs.subscribers.empty")}</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t("subs.subscribers.colClient")}</th>
                    <th>{t("subs.subscribers.colPlan")}</th>
                    <th>{t("subs.subscribers.colQuotas")}</th>
                    <th>{t("subs.subscribers.colValidity")}</th>
                    <th>{t("subs.subscribers.colStatus")}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {subscriptions.map((subscription) => (
                    <tr key={subscription.id}>
                      <td>
                        <strong>{subscription.client_name}</strong>
                      </td>
                      <td>{subscription.plan_name}</td>
                      <td className="muted-small">
                        {subscription.quotas
                          .map(
                            (quota) =>
                              `${quota.service_name}: ${quota.used}/${quota.uses_per_cycle}`,
                          )
                          .join(" · ") || "—"}
                      </td>
                      <td className="muted-small">
                        {t("subs.subscribers.until", {
                          date: formatIsoDate(
                            subscription.current_period_end,
                          ),
                        })}
                      </td>
                      <td>
                        <span
                          className={`pill ${
                            subscription.status === "ACTIVE"
                              ? "pill-active"
                              : ""
                          }`}
                        >
                          {STATUS_LABEL_KEY[subscription.status]
                            ? t(STATUS_LABEL_KEY[subscription.status])
                            : subscription.status}
                        </span>
                      </td>
                      <td>
                        <div className="row-actions">
                          {subscription.status === "ACTIVE" ||
                          subscription.status === "PENDING_PAYMENT" ? (
                            <button
                              className="button button-ghost button-small"
                              type="button"
                              onClick={() => handleCancel(subscription)}
                            >
                              {t("subs.subscribers.cancel")}
                            </button>
                          ) : null}
                          {subscription.status === "CANCELLED" ||
                          subscription.status === "EXPIRED" ? (
                            <button
                              className="button button-ghost button-small button-danger"
                              type="button"
                              onClick={() =>
                                handleDeleteSubscription(subscription)
                              }
                            >
                              {t("subs.subscribers.delete")}
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          </section>
        ) : null}

        <div
          className={
            section === "plans" && editingPlan
              ? "admin-grid subscriptions-grid"
              : "subscriptions-grid"
          }
        >
          {section === "plans" ? (
            <section className="panel">
              <div className="panel-title">
                <h2>{t("subs.plans.title")}</h2>
                <span className="muted-small">
                  {t("subs.plans.count", { count: plans.length })}
                </span>
              </div>
            {plans.length === 0 ? (
              <p className="table-empty">{t("subs.plans.empty")}</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t("subs.plans.colPlan")}</th>
                      <th>{t("subs.plans.colPrice")}</th>
                      <th>{t("subs.plans.colQuotas")}</th>
                      <th>{t("subs.plans.colStatus")}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {plans.map((plan) => (
                      <tr key={plan.id}>
                        <td>
                          <strong>{plan.name}</strong>
                          {plan.description ? (
                            <div className="muted-small">
                              {plan.description}
                            </div>
                          ) : null}
                        </td>
                        <td className="price-cell">
                          {formatPrice(plan.price)}{" "}
                          <span className="muted-small">
                            {plan.billing_cycle === "MONTHLY"
                              ? t("subs.billing.monthly")
                              : t("subs.billing.quarterly")}
                          </span>
                        </td>
                        <td className="muted-small">
                          {plan.items
                            .map(
                              (item) =>
                                `${serviceNames.get(item.service_id) ?? t("subs.plans.fallbackService")}: ${item.uses_per_cycle}x`,
                            )
                            .join(" · ")}
                        </td>
                        <td>
                          {plan.is_active ? (
                            <span className="pill pill-active">
                              {t("subs.plans.statusActive")}
                            </span>
                          ) : (
                            <span className="pill">
                              {t("subs.plans.statusInactive")}
                            </span>
                          )}
                        </td>
                        <td>
                          <div className="row-actions">
                            <button
                              className="button button-ghost button-small"
                              type="button"
                              onClick={() => startPlanEdit(plan)}
                            >
                              {t("subs.plans.edit")}
                            </button>
                            <button
                              className="button button-ghost button-small"
                              type="button"
                              onClick={() => togglePlan(plan)}
                            >
                              {plan.is_active
                                ? t("subs.plans.deactivate")
                                : t("subs.plans.activate")}
                            </button>
                            <button
                              className="button button-ghost button-small button-danger"
                              type="button"
                              onClick={() => handleDeletePlan(plan)}
                            >
                              {t("subs.plans.delete")}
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
          ) : null}

          {section === "plans" && editingPlan ? renderPlanForm() : null}

          {section === "contract" ? (
            <section className="panel">
              <div className="panel-title">
                <h2>{t("subs.contract.title")}</h2>
              </div>
            <form onSubmit={handleContract}>
              <div className="field">
                <label htmlFor="contract-client">
                  {t("subs.contract.client")}
                </label>
                <select
                  id="contract-client"
                  value={contractClientId}
                  onChange={(event) => setContractClientId(event.target.value)}
                  required
                >
                  <option value="">{t("subs.contract.select")}</option>
                  {clients.map((client) => (
                    <option key={client.id} value={client.id}>
                      {client.full_name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="contract-plan">
                  {t("subs.contract.plan")}
                </label>
                <select
                  id="contract-plan"
                  value={contractPlanId}
                  onChange={(event) => setContractPlanId(event.target.value)}
                  required
                >
                  <option value="">{t("subs.contract.select")}</option>
                  {plans
                    .filter((plan) => plan.is_active)
                    .map((plan) => (
                      <option key={plan.id} value={plan.id}>
                        {plan.name} · {formatPrice(plan.price)}
                      </option>
                    ))}
                </select>
              </div>
              <button
                className="button"
                type="submit"
                disabled={savingContract}
              >
                {savingContract
                  ? t("subs.contract.submitting")
                  : t("subs.contract.submit")}
              </button>
            </form>
            </section>
          ) : null}
        </div>

        {section === "new-plan" ? (
          <div className="subscriptions-grid">{renderPlanForm()}</div>
        ) : null}
      </div>
    </AppShell>
  );
}

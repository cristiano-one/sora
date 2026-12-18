"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { AppShell } from "@/components/app-shell";
import { useI18n } from "@/components/i18n-provider";
import {
  ApiError,
  createService,
  deleteService,
  getMe,
  getServices,
  updateService,
  type Me,
  type Service,
} from "@/lib/api";
import { formatPrice } from "@/lib/public";

type Translate = (
  key: string,
  vars?: Record<string, string | number>,
  fallback?: string,
) => string;

function commissionLabel(service: Service, t: Translate): string {
  const parts: string[] = [];
  if (service.commission_percentage) {
    parts.push(`${service.commission_percentage}%`);
  }
  if (parts.length === 0) return "—";
  const base =
    service.commission_base === "GROSS"
      ? t("catalog.services.baseGross")
      : t("catalog.services.baseNet");
  return `${parts.join(" ")} · ${base}`;
}

export default function ServicesPage() {
  const { t } = useI18n();
  const [me, setMe] = useState<Me | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [name, setName] = useState("");
  const [duration, setDuration] = useState("60");
  const [buffer, setBuffer] = useState("0");
  const [price, setPrice] = useState("120.00");
  const [cost, setCost] = useState("0.00");
  const [commissionPercentage, setCommissionPercentage] = useState("");
  const [commissionBase, setCommissionBase] = useState<"GROSS" | "NET">(
    "GROSS",
  );
  const [requiresDeposit, setRequiresDeposit] = useState(false);
  const [depositAmount, setDepositAmount] = useState("30.00");
  const [showAveragePrice, setShowAveragePrice] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Service | null>(null);

  const isManager = me?.role === "OWNER" || me?.role === "ADMIN";

  const loadServices = useCallback(async () => {
    setServices(await getServices());
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([getMe(), getServices()])
      .then(([user, data]) => {
        if (!active) return;
        setMe(user);
        setServices(data);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof ApiError
              ? err.message
              : t("catalog.services.loadError"),
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [t]);

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSaving(true);
    const payload = {
      name: name.trim(),
      duration_minutes: Number(duration),
      buffer_minutes: Number(buffer),
      price,
      cost,
      commission_percentage: commissionPercentage.trim() || null,
      commission_base: commissionBase,
      requires_deposit: requiresDeposit,
      deposit_amount: requiresDeposit ? depositAmount : null,
      show_average_price: showAveragePrice,
    };
    try {
      if (editing) {
        await updateService(editing.id, payload);
      } else {
        await createService(payload);
      }
      setName("");
      setEditing(null);
      await loadServices();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("catalog.services.saveError"),
      );
    } finally {
      setSaving(false);
    }
  }

  function startEdit(service: Service) {
    setEditing(service);
    setName(service.name);
    setDuration(String(service.duration_minutes));
    setBuffer(String(service.buffer_minutes));
    setPrice(service.price);
    setCost(service.cost);
    setCommissionPercentage(service.commission_percentage ?? "");
    setCommissionBase(service.commission_base);
    setRequiresDeposit(service.requires_deposit);
    setDepositAmount(service.deposit_amount ?? "30.00");
    setShowAveragePrice(service.show_average_price);
    setError(null);
  }

  function cancelEdit() {
    setEditing(null);
    setName("");
    setDuration("60");
    setBuffer("0");
    setPrice("120.00");
    setCost("0.00");
    setCommissionPercentage("");
    setCommissionBase("GROSS");
    setRequiresDeposit(false);
    setDepositAmount("30.00");
    setShowAveragePrice(true);
  }

  async function handleDelete(service: Service) {
    if (
      !window.confirm(
        t("catalog.services.confirmDelete", { name: service.name }),
      )
    ) {
      return;
    }
    setError(null);
    try {
      await deleteService(service.id);
      if (editing?.id === service.id) cancelEdit();
      await loadServices();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("catalog.services.deleteError"),
      );
    }
  }

  async function toggleActive(service: Service) {
    setError(null);
    try {
      await updateService(service.id, { is_active: !service.is_active });
      await loadServices();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("catalog.services.updateError"),
      );
    }
  }

  return (
    <AppShell>
      <div className="page">
        <header className="page-header">
          <div>
            <h1>{t("catalog.services.title")}</h1>
            <p>{t("catalog.services.subtitle")}</p>
          </div>
          {isManager ? (
            <div className="ai-command-actions">
              <Link className="button button-ghost" href="/estoque">
                {t("catalog.services.productsStockLink")}
              </Link>
              <Link className="button button-ghost" href="/comissoes">
                {t("catalog.services.commissionRulesLink")}
              </Link>
            </div>
          ) : null}
        </header>

        {error ? <p className="error">{error}</p> : null}

        <div className={`admin-grid ${isManager ? "" : "admin-grid-wide"}`}>
          <section className="panel">
            <div className="panel-title">
              <h2>{t("catalog.services.listTitle")}</h2>
              <span className="muted-small">
                {t("catalog.services.count", { count: services.length })}
              </span>
            </div>
            {loading ? (
              <p className="table-empty">{t("catalog.services.loading")}</p>
            ) : services.length === 0 ? (
              <p className="table-empty">{t("catalog.services.empty")}</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t("catalog.services.colService")}</th>
                      <th>{t("catalog.services.colDuration")}</th>
                      <th>{t("catalog.services.colPrice")}</th>
                      <th>{t("catalog.services.colDefaultCommission")}</th>
                      <th>{t("catalog.services.colDeposit")}</th>
                      <th>{t("catalog.services.colStatus")}</th>
                      {isManager ? <th /> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {services.map((service) => (
                      <tr key={service.id}>
                        <td>
                          <strong>{service.name}</strong>
                          {service.description ? (
                            <div className="muted-small">
                              {service.description}
                            </div>
                          ) : null}
                        </td>
                        <td>
                          {service.duration_minutes} min
                          {service.buffer_minutes > 0
                            ? ` + ${service.buffer_minutes}`
                            : ""}
                        </td>
                        <td className="price-cell">
                          {formatPrice(service.price)}
                        </td>
                        <td>{commissionLabel(service, t)}</td>
                        <td className="price-cell">
                          {service.requires_deposit
                            ? formatPrice(service.deposit_amount)
                            : "—"}
                        </td>
                        <td>
                          {service.is_active ? (
                            <span className="pill pill-active">
                              {t("catalog.services.statusActive")}
                            </span>
                          ) : (
                            <span className="pill">
                              {t("catalog.services.statusInactive")}
                            </span>
                          )}
                        </td>
                        {isManager ? (
                          <td>
                            <div className="row-actions">
                              <button
                                className="button button-ghost button-small"
                                type="button"
                                onClick={() => startEdit(service)}
                              >
                                {t("catalog.services.edit")}
                              </button>
                              <button
                                className="button button-ghost button-small"
                                type="button"
                                onClick={() => toggleActive(service)}
                              >
                                {service.is_active
                                  ? t("catalog.services.deactivate")
                                  : t("catalog.services.activate")}
                              </button>
                              <button
                                className="button button-ghost button-small button-danger"
                                type="button"
                                onClick={() => handleDelete(service)}
                              >
                                {t("catalog.services.delete")}
                              </button>
                            </div>
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {isManager ? (
            <section className="panel">
              <div className="panel-title">
                <h2>
                  {editing
                    ? t("catalog.services.formEditTitle")
                    : t("catalog.services.formNewTitle")}
                </h2>
                {editing ? (
                  <button
                    className="button button-ghost button-small"
                    type="button"
                    onClick={cancelEdit}
                  >
                    {t("catalog.services.cancelEdit")}
                  </button>
                ) : null}
              </div>
              <form onSubmit={handleSave}>
                <div className="field">
                  <label htmlFor="service-name">
                    {t("catalog.services.fieldName")}
                  </label>
                  <input
                    id="service-name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    required
                    maxLength={255}
                  />
                </div>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="service-duration">
                    {t("catalog.services.fieldDuration")}
                  </label>
                    <input
                      id="service-duration"
                      type="number"
                      min={5}
                      value={duration}
                      onChange={(event) => setDuration(event.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="service-buffer">
                    {t("catalog.services.fieldBuffer")}
                  </label>
                    <input
                      id="service-buffer"
                      type="number"
                      min={0}
                      value={buffer}
                      onChange={(event) => setBuffer(event.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="service-price">
                    {t("catalog.services.fieldPrice")}
                  </label>
                    <input
                      id="service-price"
                      value={price}
                      onChange={(event) => setPrice(event.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="service-cost">
                    {t("catalog.services.fieldCost")}
                  </label>
                    <input
                      id="service-cost"
                      value={cost}
                      onChange={(event) => setCost(event.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="service-commission-percentage">
                      {t("catalog.services.fieldCommission")}
                    </label>
                    <input
                      id="service-commission-percentage"
                      value={commissionPercentage}
                      onChange={(event) =>
                        setCommissionPercentage(event.target.value)
                      }
                      inputMode="decimal"
                      placeholder={t(
                        "catalog.services.commissionPlaceholder",
                      )}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="service-commission-base">
                      {t("catalog.services.fieldCommissionBase")}
                    </label>
                    <select
                      id="service-commission-base"
                      value={commissionBase}
                      onChange={(event) =>
                        setCommissionBase(
                          event.target.value as "GROSS" | "NET",
                        )
                      }
                    >
                      <option value="GROSS">
                        {t("catalog.services.baseGross")}
                      </option>
                      <option value="NET">
                        {t("catalog.services.baseNet")}
                      </option>
                    </select>
                  </div>
                </div>

                <div className="checkbox-field">
                  <input
                    id="service-deposit"
                    type="checkbox"
                    checked={requiresDeposit}
                    onChange={(event) =>
                      setRequiresDeposit(event.target.checked)
                    }
                  />
                  <label htmlFor="service-deposit">
                    {t("catalog.services.requiresDeposit")}
                  </label>
                </div>

                {requiresDeposit ? (
                  <div className="field">
                    <label htmlFor="service-deposit-amount">
                      {t("catalog.services.depositAmount")}
                    </label>
                    <input
                      id="service-deposit-amount"
                      value={depositAmount}
                      onChange={(event) =>
                        setDepositAmount(event.target.value)
                      }
                    />
                  </div>
                ) : null}

                <div className="checkbox-field">
                  <input
                    id="service-price-visible"
                    type="checkbox"
                    checked={showAveragePrice}
                    onChange={(event) =>
                      setShowAveragePrice(event.target.checked)
                    }
                  />
                  <label htmlFor="service-price-visible">
                    {t("catalog.services.showAveragePrice")}
                  </label>
                </div>

                <button className="button" type="submit" disabled={saving}>
                  {saving
                    ? t("catalog.services.saving")
                    : editing
                      ? t("catalog.services.saveChanges")
                      : t("catalog.services.create")}
                </button>
              </form>
            </section>
          ) : null}
        </div>
      </div>
    </AppShell>
  );
}

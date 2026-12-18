"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { AppShell } from "@/components/app-shell";
import { useI18n } from "@/components/i18n-provider";
import {
  ApiError,
  createPackage,
  deletePackage,
  getMe,
  getPackages,
  getServices,
  updatePackage,
  type Me,
  type Package,
  type Service,
} from "@/lib/api";
import { formatPrice } from "@/lib/public";

export default function PackagesPage() {
  const { t } = useI18n();
  const [me, setMe] = useState<Me | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [packages, setPackages] = useState<Package[]>([]);
  const [pkgName, setPkgName] = useState("");
  const [pkgDescription, setPkgDescription] = useState("");
  const [pkgPrice, setPkgPrice] = useState("0.00");
  const [pkgActive, setPkgActive] = useState(true);
  const [pkgItems, setPkgItems] = useState<Record<string, number>>({});
  const [editingPackage, setEditingPackage] = useState<Package | null>(null);
  const [loading, setLoading] = useState(true);
  const [packageSaving, setPackageSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isManager = me?.role === "OWNER" || me?.role === "ADMIN";

  const loadPackages = useCallback(async () => {
    setPackages(await getPackages());
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([getMe(), getPackages(), getServices()])
      .then(([user, packageData, serviceData]) => {
        if (!active) return;
        setMe(user);
        setPackages(packageData);
        setServices(serviceData);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof ApiError
              ? err.message
              : t("catalog.packages.loadError"),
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

  function cancelPackageEdit() {
    setEditingPackage(null);
    setPkgName("");
    setPkgDescription("");
    setPkgPrice("0.00");
    setPkgActive(true);
    setPkgItems({});
    setError(null);
  }

  function startPackageEdit(item: Package) {
    setEditingPackage(item);
    setPkgName(item.name);
    setPkgDescription(item.description ?? "");
    setPkgPrice(item.total_price);
    setPkgActive(item.is_active);
    setPkgItems(
      Object.fromEntries(
        item.items.map((entry) => [entry.service_id, entry.quantity]),
      ),
    );
    setError(null);
  }

  async function handleSavePackage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const items = Object.entries(pkgItems)
      .filter(([, quantity]) => quantity > 0)
      .map(([service_id, quantity]) => ({ service_id, quantity }));
    if (!editingPackage && items.length === 0) {
      setError(t("catalog.packages.validationNoItems"));
      return;
    }
    setPackageSaving(true);
    try {
      if (editingPackage) {
        await updatePackage(editingPackage.id, {
          name: pkgName.trim(),
          description: pkgDescription.trim() || null,
          total_price: pkgPrice,
          is_active: pkgActive,
        });
      } else {
        await createPackage({
          name: pkgName.trim(),
          description: pkgDescription.trim() || null,
          total_price: pkgPrice,
          items,
          is_active: pkgActive,
        });
      }
      cancelPackageEdit();
      await loadPackages();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("catalog.packages.saveError"),
      );
    } finally {
      setPackageSaving(false);
    }
  }

  async function handleDeletePackage(item: Package) {
    if (
      !window.confirm(
        t("catalog.packages.confirmDelete", { name: item.name }),
      )
    ) {
      return;
    }
    setError(null);
    try {
      await deletePackage(item.id);
      if (editingPackage?.id === item.id) cancelPackageEdit();
      await loadPackages();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("catalog.packages.deleteError"),
      );
    }
  }

  async function togglePackageActive(item: Package) {
    setError(null);
    try {
      await updatePackage(item.id, { is_active: !item.is_active });
      await loadPackages();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("catalog.packages.updateError"),
      );
    }
  }

  function composition(item: Package): string {
    return item.items
      .map((entry) => {
        const service = services.find(
          (candidate) => candidate.id === entry.service_id,
        );
        return `${service?.name ?? t("catalog.packages.fallbackService")} ×${entry.quantity}`;
      })
      .join(" · ");
  }

  return (
    <AppShell>
      <div className="page">
        <header className="page-header">
          <div>
            <h1>{t("catalog.packages.title")}</h1>
            <p>{t("catalog.packages.subtitle")}</p>
          </div>
          {isManager ? (
            <Link className="button button-ghost" href="/estoque">
              {t("catalog.packages.productsStockLink")}
            </Link>
          ) : null}
        </header>

        {error ? <p className="error">{error}</p> : null}

        <div className={`admin-grid ${isManager ? "" : "admin-grid-wide"}`}>
          <section className="panel">
            <div className="panel-title">
              <h2>{t("catalog.packages.listTitle")}</h2>
              <span className="muted-small">
                {t("catalog.packages.count", { count: packages.length })}
              </span>
            </div>
            {loading ? (
              <p className="table-empty">{t("catalog.packages.loading")}</p>
            ) : packages.length === 0 ? (
              <p className="table-empty">{t("catalog.packages.empty")}</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t("catalog.packages.colPackage")}</th>
                      <th>{t("catalog.packages.colComposition")}</th>
                      <th>{t("catalog.packages.colPrice")}</th>
                      <th>{t("catalog.packages.colStatus")}</th>
                      {isManager ? <th /> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {packages.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <strong>{item.name}</strong>
                          {item.description ? (
                            <div className="muted-small">
                              {item.description}
                            </div>
                          ) : null}
                        </td>
                        <td>{composition(item)}</td>
                        <td className="price-cell">
                          {formatPrice(item.total_price)}
                        </td>
                        <td>
                          {item.is_active ? (
                            <span className="pill pill-active">
                              {t("catalog.packages.statusActive")}
                            </span>
                          ) : (
                            <span className="pill">
                              {t("catalog.packages.statusInactive")}
                            </span>
                          )}
                        </td>
                        {isManager ? (
                          <td>
                            <div className="row-actions">
                              <button
                                className="button button-ghost button-small"
                                type="button"
                                onClick={() => startPackageEdit(item)}
                              >
                                {t("catalog.packages.edit")}
                              </button>
                              <button
                                className="button button-ghost button-small"
                                type="button"
                                onClick={() => togglePackageActive(item)}
                              >
                                {item.is_active
                                  ? t("catalog.packages.deactivate")
                                  : t("catalog.packages.activate")}
                              </button>
                              <button
                                className="button button-ghost button-small button-danger"
                                type="button"
                                onClick={() => handleDeletePackage(item)}
                              >
                                {t("catalog.packages.delete")}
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
                  {editingPackage
                    ? t("catalog.packages.formEditTitle")
                    : t("catalog.packages.formNewTitle")}
                </h2>
                {editingPackage ? (
                  <button
                    className="button button-ghost button-small"
                    type="button"
                    onClick={cancelPackageEdit}
                  >
                    {t("catalog.packages.cancelEdit")}
                  </button>
                ) : null}
              </div>
              <form onSubmit={handleSavePackage}>
                <div className="field">
                  <label htmlFor="package-name">
                    {t("catalog.packages.fieldName")}
                  </label>
                  <input
                    id="package-name"
                    value={pkgName}
                    onChange={(event) => setPkgName(event.target.value)}
                    required
                    maxLength={255}
                  />
                </div>
                <div className="field">
                  <label htmlFor="package-description">
                    {t("catalog.packages.fieldDescription")}
                  </label>
                  <textarea
                    id="package-description"
                    value={pkgDescription}
                    onChange={(event) =>
                      setPkgDescription(event.target.value)
                    }
                    rows={2}
                    maxLength={2000}
                  />
                </div>
                <div className="field">
                  <label htmlFor="package-price">
                    {t("catalog.packages.fieldPrice")}
                  </label>
                  <input
                    id="package-price"
                    value={pkgPrice}
                    onChange={(event) => setPkgPrice(event.target.value)}
                    required
                  />
                </div>

                <div className="field">
                  <label>{t("catalog.packages.includedServices")}</label>
                  {services.length === 0 ? (
                    <p className="muted-small">
                      {t("catalog.packages.noServices")}
                    </p>
                  ) : (
                    <div className="package-items">
                      {services.map((service) => (
                        <label
                          className="package-item"
                          key={service.id}
                          htmlFor={`package-item-${service.id}`}
                        >
                          <span>
                            {service.name}
                            <small>
                              {" "}
                              · {formatPrice(service.price)}
                            </small>
                          </span>
                          <input
                            id={`package-item-${service.id}`}
                            type="number"
                            min={0}
                            max={100}
                            value={pkgItems[service.id] ?? 0}
                            onChange={(event) =>
                              setPkgItems((current) => ({
                                ...current,
                                [service.id]: Number(event.target.value),
                              }))
                            }
                          />
                        </label>
                      ))}
                    </div>
                  )}
                </div>

                <div className="checkbox-field">
                  <input
                    id="package-active"
                    type="checkbox"
                    checked={pkgActive}
                    onChange={(event) => setPkgActive(event.target.checked)}
                  />
                  <label htmlFor="package-active">
                    {t("catalog.packages.active")}
                  </label>
                </div>

                {editingPackage ? (
                  <p className="muted-small">
                    {t("catalog.packages.editNote")}
                  </p>
                ) : null}

                <button
                  className="button"
                  type="submit"
                  disabled={packageSaving}
                >
                  {packageSaving
                    ? t("catalog.packages.saving")
                    : editingPackage
                      ? t("catalog.packages.saveChanges")
                      : t("catalog.packages.create")}
                </button>
              </form>
            </section>
          ) : null}
        </div>
      </div>
    </AppShell>
  );
}

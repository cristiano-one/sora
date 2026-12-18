"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";

import { AppShell } from "@/components/app-shell";
import { useI18n } from "@/components/i18n-provider";
import { InfoHint } from "@/components/info-hint";
import {
  addStockMovement,
  ApiError,
  createInventoryItem,
  deleteInventoryItem,
  deleteStockMovement,
  getInventory,
  getMe,
  getStockMovements,
  updateInventoryItem,
  updateStockMovement,
  type InventoryItem,
  type Me,
  type StockMovement,
  type StockMovementInput,
} from "@/lib/api";
import { formatIsoDate, formatTime } from "@/lib/agenda";
import { sumMoney } from "@/lib/finance";
import { formatAccessKey, formatTaxId, onlyDigits } from "@/lib/masks";
import { normalizeDecimal } from "@/lib/money";
import { formatPrice } from "@/lib/public";

type Translate = (
  key: string,
  vars?: Record<string, string | number>,
  fallback?: string,
) => string;

function commissionLabel(item: InventoryItem, t: Translate): string {
  const parts: string[] = [];
  if (item.commission_percentage) {
    parts.push(`${item.commission_percentage}%`);
  }
  if (parts.length === 0) return "—";
  const base =
    item.commission_base === "GROSS"
      ? t("stock.baseGross")
      : t("stock.baseNet");
  return `${parts.join(" ")} · ${base}`;
}

const KIND_LABEL_KEY: Record<InventoryItem["kind"], string> = {
  PRODUCT: "stock.kind.PRODUCT",
  SUPPLY: "stock.kind.SUPPLY",
};

const MOVEMENT_LABEL_KEY: Record<StockMovement["kind"], string> = {
  IN: "stock.movementKind.IN",
  OUT: "stock.movementKind.OUT",
  ADJUSTMENT: "stock.movementKind.ADJUSTMENT",
};

const DOCUMENT_LABEL_KEY: Record<
  NonNullable<StockMovement["document_type"]>,
  string
> = {
  NFE: "stock.documentType.NFE",
  RECEIPT: "stock.documentType.RECEIPT",
  OTHER: "stock.documentType.OTHER",
};

const PAYMENT_LABEL_KEY: Record<
  NonNullable<StockMovement["payment_method"]>,
  string
> = {
  CASH: "stock.payment.CASH",
  PIX: "stock.payment.PIX",
  CARD: "stock.payment.CARD",
  TRANSFER: "stock.payment.TRANSFER",
  BOLETO: "stock.payment.BOLETO",
  OTHER: "stock.payment.OTHER",
};

function movementDocumentLabel(movement: StockMovement, t: Translate): string {
  const parts: string[] = [];
  if (movement.document_type) {
    parts.push(t(DOCUMENT_LABEL_KEY[movement.document_type]));
    if (movement.document_number) parts.push(movement.document_number);
    if (movement.document_series) {
      parts.push(
        t("stock.documentSeries", { series: movement.document_series }),
      );
    }
  }
  if (movement.payment_method) {
    parts.push(t(PAYMENT_LABEL_KEY[movement.payment_method]));
  }
  return parts.join(" · ") || t("stock.noDocument");
}

export default function InventoryPage() {
  const { t } = useI18n();
  const [me, setMe] = useState<Me | null>(null);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<
    "ALL" | InventoryItem["kind"]
  >("ALL");

  const [name, setName] = useState("");
  const [sku, setSku] = useState("");
  const [kind, setKind] = useState<InventoryItem["kind"]>("PRODUCT");
  const [unit, setUnit] = useState("un");
  const [quantity, setQuantity] = useState("0.000");
  const [minQuantity, setMinQuantity] = useState("0.000");
  const [unitCost, setUnitCost] = useState("0.00");
  const [salePrice, setSalePrice] = useState("0.00");
  const [commissionPercentage, setCommissionPercentage] = useState("");
  const [commissionBase, setCommissionBase] = useState<"GROSS" | "NET">(
    "GROSS",
  );
  const [active, setActive] = useState(true);
  const [editing, setEditing] = useState<InventoryItem | null>(null);

  const [movingItem, setMovingItem] = useState<InventoryItem | null>(null);
  const [editingMovement, setEditingMovement] = useState<StockMovement | null>(
    null,
  );
  const [movementKind, setMovementKind] =
    useState<StockMovement["kind"]>("IN");
  const [movementQuantity, setMovementQuantity] = useState("1.000");
  const [movementReason, setMovementReason] = useState("");
  const [documentType, setDocumentType] = useState<
    NonNullable<StockMovement["document_type"]> | ""
  >("");
  const [documentNumber, setDocumentNumber] = useState("");
  const [documentSeries, setDocumentSeries] = useState("");
  const [supplierName, setSupplierName] = useState("");
  const [supplierTaxId, setSupplierTaxId] = useState("");
  const [issueDate, setIssueDate] = useState("");
  const [totalAmount, setTotalAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<
    NonNullable<StockMovement["payment_method"]> | ""
  >("");
  const [accessKey, setAccessKey] = useState("");
  const [movements, setMovements] = useState<StockMovement[]>([]);

  const load = useCallback(async () => {
    setItems(await getInventory());
  }, []);

  useEffect(() => {
    let activeRequest = true;
    Promise.all([getMe(), getInventory()])
      .then(([user, data]) => {
        if (!activeRequest) return;
        setMe(user);
        setItems(data);
      })
      .catch((err) => {
        if (!activeRequest) return;
        setError(
          err instanceof ApiError
            ? err.message
            : t("stock.loadError"),
        );
      })
      .finally(() => {
        if (activeRequest) setLoading(false);
      });
    return () => {
      activeRequest = false;
    };
  }, [t]);

  function resetItemForm() {
    setEditing(null);
    setName("");
    setSku("");
    setKind("PRODUCT");
    setUnit("un");
    setQuantity("0.000");
    setMinQuantity("0.000");
    setUnitCost("0.00");
    setSalePrice("0.00");
    setCommissionPercentage("");
    setCommissionBase("GROSS");
    setActive(true);
  }

  function startNewItem(nextKind: InventoryItem["kind"] = "PRODUCT") {
    setMovingItem(null);
    setEditingMovement(null);
    setMovements([]);
    resetItemForm();
    setKind(nextKind);
    setError(null);
    setNotice(null);
    window.setTimeout(() => {
      document.getElementById("item-name")?.focus();
    }, 0);
  }

  function startEdit(item: InventoryItem) {
    setMovingItem(null);
    setEditingMovement(null);
    setEditing(item);
    setName(item.name);
    setSku(item.sku ?? "");
    setKind(item.kind);
    setUnit(item.unit);
    setQuantity(item.quantity);
    setMinQuantity(item.min_quantity);
    setUnitCost(item.unit_cost);
    setSalePrice(item.sale_price);
    setCommissionPercentage(item.commission_percentage ?? "");
    setCommissionBase(item.commission_base);
    setActive(item.is_active);
    setError(null);
    setNotice(null);
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        sku: sku.trim() || null,
        kind,
        unit: unit.trim(),
        min_quantity: normalizeDecimal(minQuantity),
        unit_cost: normalizeDecimal(unitCost),
        sale_price: normalizeDecimal(salePrice),
        commission_percentage: commissionPercentage.trim() || null,
        commission_base: commissionBase,
        is_active: active,
      };
      if (editing) {
        await updateInventoryItem(editing.id, payload);
      } else {
        await createInventoryItem({
          ...payload,
          quantity: normalizeDecimal(quantity),
        });
      }
      resetItemForm();
      await load();
      setNotice(
        editing ? t("stock.itemUpdated") : t("stock.itemCreated"),
      );
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("stock.itemSaveError"),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(item: InventoryItem) {
    if (
      !window.confirm(
        t("stock.confirmDeleteItem", { name: item.name }),
      )
    ) {
      return;
    }
    setError(null);
    setNotice(null);
    try {
      await deleteInventoryItem(item.id);
      if (editing?.id === item.id) resetItemForm();
      if (movingItem?.id === item.id) {
        setMovingItem(null);
        setEditingMovement(null);
        setMovements([]);
      }
      await load();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("stock.itemDeleteError"),
      );
    }
  }

  function resetMovementDocument() {
    setDocumentType("");
    setDocumentNumber("");
    setDocumentSeries("");
    setSupplierName("");
    setSupplierTaxId("");
    setIssueDate("");
    setTotalAmount("");
    setPaymentMethod("");
    setAccessKey("");
  }

  function resetMovementForm() {
    setEditingMovement(null);
    setMovementKind("IN");
    setMovementQuantity("1.000");
    setMovementReason("");
    resetMovementDocument();
  }

  function fillMovementForm(movement: StockMovement) {
    setMovementKind(movement.kind);
    setMovementQuantity(movement.quantity);
    setMovementReason(movement.reason ?? "");
    setDocumentType(movement.document_type ?? "");
    setDocumentNumber(movement.document_number ?? "");
    setDocumentSeries(movement.document_series ?? "");
    setSupplierName(movement.supplier_name ?? "");
    setSupplierTaxId(movement.supplier_tax_id ?? "");
    setIssueDate(movement.issue_date ?? "");
    setTotalAmount(movement.total_amount ?? "");
    setPaymentMethod(movement.payment_method ?? "");
    setAccessKey(movement.access_key ?? "");
  }

  async function loadMovements(itemId: string) {
    try {
      setMovements(await getStockMovements(itemId));
    } catch {
      setMovements([]);
    }
  }

  async function startMovement(
    item: InventoryItem,
    movement: StockMovement | null = null,
  ) {
    setEditing(null);
    setMovingItem(item);
    setError(null);
    setNotice(null);
    setEditingMovement(movement);
    if (movement) fillMovementForm(movement);
    else resetMovementForm();
    await loadMovements(item.id);
  }

  function startEditMovement(movement: StockMovement) {
    setError(null);
    setNotice(null);
    setEditingMovement(movement);
    fillMovementForm(movement);
  }

  async function refreshMovingItem(itemId: string) {
    const refreshed = await getInventory();
    setItems(refreshed);
    const current = refreshed.find((item) => item.id === itemId);
    if (current) setMovingItem(current);
  }

  async function handleMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!movingItem) return;
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      const payload: StockMovementInput = {
        kind: movementKind,
        quantity: normalizeDecimal(movementQuantity),
        reason: movementReason.trim() || null,
        ...(movementKind === "IN"
          ? {
              document_type: documentType || null,
              document_number: documentNumber.trim() || null,
              document_series: documentSeries.trim() || null,
              supplier_name: supplierName.trim() || null,
              supplier_tax_id: supplierTaxId.trim() || null,
              issue_date: issueDate || null,
              total_amount: totalAmount.trim()
                ? normalizeDecimal(totalAmount)
                : null,
              payment_method: paymentMethod || null,
              access_key: onlyDigits(accessKey) || null,
            }
          : {}),
      };
      const wasEditing = editingMovement !== null;
      if (editingMovement) {
        await updateStockMovement(
          movingItem.id,
          editingMovement.id,
          payload,
        );
      } else {
        await addStockMovement(movingItem.id, payload);
      }
      await refreshMovingItem(movingItem.id);
      await loadMovements(movingItem.id);
      resetMovementForm();
      setNotice(
        wasEditing
          ? t("stock.movementUpdated")
          : t("stock.movementCreated"),
      );
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("stock.movementSaveError"),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteMovement(movement: StockMovement) {
    if (!movingItem) return;
    if (!window.confirm(t("stock.confirmDeleteMovement"))) {
      return;
    }
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      await deleteStockMovement(movingItem.id, movement.id);
      await refreshMovingItem(movingItem.id);
      await loadMovements(movingItem.id);
      if (editingMovement?.id === movement.id) resetMovementForm();
      setNotice(t("stock.movementDeleted"));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("stock.movementDeleteError"),
      );
    } finally {
      setSaving(false);
    }
  }

  const isManager = me?.role === "OWNER" || me?.role === "ADMIN";
  const lowStockCount = items.filter((item) => item.low_stock).length;
  const productCount = items.filter((item) => item.kind === "PRODUCT").length;
  const stockValue = sumMoney(items.map((item) => item.total_value));
  const filteredItems = useMemo(() => {
    const term = query.trim().toLowerCase();
    return items.filter((item) => {
      if (kindFilter !== "ALL" && item.kind !== kindFilter) return false;
      if (!term) return true;
      return (
        item.name.toLowerCase().includes(term) ||
        (item.sku ?? "").toLowerCase().includes(term)
      );
    });
  }, [items, kindFilter, query]);

  return (
    <AppShell>
      <div className="page">
        <header className="page-header">
          <div>
            <h1>{t("stock.title")}</h1>
            <p>{t("stock.subtitle")}</p>
          </div>
          <div className="ai-command-actions">
            {isManager ? (
              <>
                <button
                  className="button"
                  type="button"
                  onClick={() => startNewItem("PRODUCT")}
                >
                  {t("stock.newProduct")}
                </button>
                <button
                  className="button button-ghost"
                  type="button"
                  disabled={items.length === 0}
                  onClick={() =>
                    items[0] ? void startMovement(items[0]) : undefined
                  }
                >
                  {t("stock.moveStock")}
                </button>
                <Link className="button button-ghost" href="/catalogo/servicos">
                  {t("stock.servicesCatalogLink")}
                </Link>
                <Link className="button button-ghost" href="/comissoes">
                  {t("stock.commissionRulesLink")}
                </Link>
              </>
            ) : null}
          </div>
        </header>

        {error ? <p className="error">{error}</p> : null}
        {notice ? <p className="public-notice">{notice}</p> : null}

        {me && !isManager ? (
          <p className="error">{t("stock.restricted")}</p>
        ) : (
          <>
            <section className="inventory-kpis">
              <div className="inventory-kpi">
                <span>{t("stock.kpiItems")}</span>
                <strong>{items.length}</strong>
              </div>
              <div className="inventory-kpi">
                <span>{t("stock.kpiProducts")}</span>
                <strong>{productCount}</strong>
              </div>
              <div className="inventory-kpi">
                <span>{t("stock.kpiLowStock")}</span>
                <strong>{lowStockCount}</strong>
              </div>
              <div className="inventory-kpi">
                <span>{t("stock.kpiStockValue")}</span>
                <strong>{formatPrice(stockValue)}</strong>
              </div>
            </section>

            <section className="panel inventory-toolbar">
              <div className="field">
                <label htmlFor="inventory-search">
                  {t("stock.search")}
                </label>
                <input
                  id="inventory-search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t("stock.searchPlaceholder")}
                />
              </div>
              <div className="field">
                <label htmlFor="inventory-kind-filter">
                  {t("stock.type")}
                </label>
                <select
                  id="inventory-kind-filter"
                  value={kindFilter}
                  onChange={(event) =>
                    setKindFilter(
                      event.target.value as "ALL" | InventoryItem["kind"],
                    )
                  }
                >
                  <option value="ALL">{t("stock.filterAll")}</option>
                  <option value="PRODUCT">
                    {t("stock.filterProducts")}
                  </option>
                  <option value="SUPPLY">
                    {t("stock.filterSupplies")}
                  </option>
                </select>
              </div>
              <span className="muted-small">
                {t("stock.showing", {
                  shown: filteredItems.length,
                  total: items.length,
                })}
              </span>
            </section>

            <div className="admin-grid">
              <section className="panel">
                <div className="panel-title">
                  <h2>{t("stock.listTitle")}</h2>
                  <span className="muted-small">{filteredItems.length}</span>
                </div>
                {loading ? (
                  <p className="table-empty">{t("stock.loading")}</p>
                ) : filteredItems.length === 0 ? (
                  <div className="table-empty">
                    <p>
                      {items.length === 0
                        ? t("stock.empty")
                        : t("stock.emptyFiltered")}
                    </p>
                    {items.length === 0 ? (
                      <button
                        className="button"
                        type="button"
                        onClick={() => startNewItem("PRODUCT")}
                      >
                        {t("stock.createFirst")}
                      </button>
                    ) : null}
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table inventory-table">
                      <thead>
                        <tr>
                          <th>{t("stock.colItem")}</th>
                          <th>{t("stock.colStock")}</th>
                          <th>{t("stock.colPrice")}</th>
                          <th>{t("stock.colStatus")}</th>
                          <th className="inventory-actions-col">
                            {t("stock.colActions")}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredItems.map((item) => (
                          <tr key={item.id}>
                            <td>
                              <strong>{item.name}</strong>
                              <div className="muted-small">
                                {item.sku
                                  ? `${t("stock.skuLabel", { sku: item.sku })} · `
                                  : ""}
                                {t(KIND_LABEL_KEY[item.kind])} · {item.unit}
                              </div>
                            </td>
                            <td>
                              <strong>
                                {item.quantity} {item.unit}
                              </strong>
                              <div className="muted-small">
                                {t("stock.minStock", {
                                  quantity: item.min_quantity,
                                  unit: item.unit,
                                })}
                              </div>
                            </td>
                            <td>
                              <strong>{formatPrice(item.sale_price)}</strong>
                              <div className="muted-small">
                                {t("stock.costLabel", {
                                  price: formatPrice(item.unit_cost) ?? "",
                                })}
                                {item.margin_percentage !== null
                                  ? ` · ${t("stock.marginLabel", {
                                      percent: item.margin_percentage,
                                    })}`
                                  : ""}
                              </div>
                            </td>
                            <td>
                              {item.low_stock ? (
                                <span className="pill pill-blocked">
                                  {t("stock.statusRestock")}
                                </span>
                              ) : !item.is_active ? (
                                <span className="pill">
                                  {t("stock.statusInactive")}
                                </span>
                              ) : (
                                <span className="pill pill-active">
                                  {t("stock.statusOk")}
                                </span>
                              )}
                              <div className="muted-small">
                                {t("stock.commissionLabel", {
                                  label: commissionLabel(item, t),
                                })}
                              </div>
                            </td>
                            <td>
                              <div className="row-actions inventory-row-actions">
                                <button
                                  className="button button-ghost button-small"
                                  type="button"
                                  onClick={() => startEdit(item)}
                                >
                                  {t("stock.edit")}
                                </button>
                                <button
                                  className="button button-ghost button-small button-danger"
                                  type="button"
                                  onClick={() => void handleDelete(item)}
                                >
                                  {t("stock.delete")}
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
                    {movingItem
                      ? editingMovement
                        ? t("stock.editMovementTitle")
                        : t("stock.moveItemTitle", {
                            name: movingItem.name,
                          })
                      : editing
                        ? t("stock.editItemTitle")
                        : t("stock.newItemTitle")}
                  </h2>
                  {movingItem || editing ? (
                    <button
                      className="button button-ghost button-small"
                      type="button"
                      onClick={() => {
                        setMovingItem(null);
                        setEditingMovement(null);
                        setMovements([]);
                        resetMovementForm();
                        resetItemForm();
                      }}
                    >
                      {t("stock.back")}
                    </button>
                  ) : null}
                </div>

                {movingItem ? (
                  <>
                    <div className="field">
                      <label htmlFor="movement-item">
                        {t("stock.movementItem")}
                      </label>
                      <select
                        id="movement-item"
                        value={movingItem.id}
                        disabled={editingMovement !== null}
                        onChange={(event) => {
                          const selected = items.find(
                            (item) => item.id === event.target.value,
                          );
                          if (selected) void startMovement(selected);
                        }}
                      >
                        {items.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name} · {t(KIND_LABEL_KEY[item.kind])}
                          </option>
                        ))}
                      </select>
                      <span className="muted-small">
                        {t("stock.currentBalance", {
                          quantity: movingItem.quantity,
                          unit: movingItem.unit,
                          cost: formatPrice(movingItem.unit_cost) ?? "",
                          sale: formatPrice(movingItem.sale_price) ?? "",
                        })}
                      </span>
                    </div>

                    <form onSubmit={handleMovement}>
                      {editingMovement ? (
                        <p className="public-notice">
                          {t("stock.editingMovementNotice")}
                        </p>
                      ) : null}
                      <div className="form-grid">
                        <div className="field">
                          <div className="field-label-row">
                            <label htmlFor="movement-kind">
                              {t("stock.movementType")}
                            </label>
                            <InfoHint
                              text={t("stock.movementTypeHint")}
                              label={t("stock.movementTypeHintLabel")}
                            />
                          </div>
                          <select
                            id="movement-kind"
                            value={movementKind}
                            onChange={(event) =>
                              setMovementKind(
                                event.target.value as StockMovement["kind"],
                              )
                            }
                          >
                            <option value="IN">
                              {t("stock.movementTypeIn")}
                            </option>
                            <option value="OUT">
                              {t("stock.movementTypeOut")}
                            </option>
                            <option value="ADJUSTMENT">
                              {t("stock.movementTypeAdjustment")}
                            </option>
                          </select>
                        </div>
                        <div className="field">
                          <div className="field-label-row">
                            <label htmlFor="movement-quantity">
                              {t("stock.quantity")}
                            </label>
                            <InfoHint
                              text={t("stock.quantityHint")}
                              label={t("stock.quantityHintLabel")}
                            />
                          </div>
                          <input
                            id="movement-quantity"
                            inputMode="decimal"
                            value={movementQuantity}
                            onChange={(event) =>
                              setMovementQuantity(event.target.value)
                            }
                            required
                          />
                        </div>
                      </div>
                      <div className="field">
                        <label htmlFor="movement-reason">
                          {t("stock.reason")}
                        </label>
                        <input
                          id="movement-reason"
                          value={movementReason}
                          onChange={(event) =>
                            setMovementReason(event.target.value)
                          }
                          maxLength={500}
                          placeholder={t("stock.reasonPlaceholder")}
                        />
                      </div>
                      {movementKind === "IN" ? (
                        <div className="section-gap">
                          <div className="panel-title">
                            <h3>
                              {t("stock.invoiceSection")}{" "}
                              <InfoHint
                                text={t("stock.invoiceHint")}
                                label={t("stock.invoiceHintLabel")}
                              />
                            </h3>
                          </div>
                          <p className="muted-small">
                            {t("stock.invoiceDescription")}
                          </p>
                          <div className="form-grid">
                            <div className="field">
                              <label htmlFor="document-type">
                                {t("stock.document")}
                              </label>
                              <select
                                id="document-type"
                                value={documentType}
                                onChange={(event) =>
                                  setDocumentType(
                                    event.target
                                      .value as NonNullable<
                                      StockMovement["document_type"]
                                    >,
                                  )
                                }
                              >
                                <option value="">
                                  {t("stock.documentNone")}
                                </option>
                                <option value="NFE">
                                  {t("stock.documentType.NFE")}
                                </option>
                                <option value="RECEIPT">
                                  {t("stock.documentType.RECEIPT")}
                                </option>
                                <option value="OTHER">
                                  {t("stock.documentType.OTHER")}
                                </option>
                              </select>
                            </div>
                            <div className="field">
                              <label htmlFor="document-number">
                                {t("stock.documentNumber")}
                              </label>
                              <input
                                id="document-number"
                                value={documentNumber}
                                onChange={(event) =>
                                  setDocumentNumber(event.target.value)
                                }
                                maxLength={60}
                                placeholder="000123"
                              />
                            </div>
                            <div className="field">
                              <label htmlFor="document-series">
                                {t("stock.documentSeriesLabel")}
                              </label>
                              <input
                                id="document-series"
                                value={documentSeries}
                                onChange={(event) =>
                                  setDocumentSeries(event.target.value)
                                }
                                maxLength={20}
                                placeholder="1"
                              />
                            </div>
                            <div className="field">
                              <label htmlFor="issue-date">
                                {t("stock.issueDate")}
                              </label>
                              <input
                                id="issue-date"
                                type="date"
                                value={issueDate}
                                onChange={(event) =>
                                  setIssueDate(event.target.value)
                                }
                              />
                            </div>
                            <div className="field">
                              <label htmlFor="supplier-name">
                                {t("stock.supplier")}
                              </label>
                              <input
                                id="supplier-name"
                                value={supplierName}
                                onChange={(event) =>
                                  setSupplierName(event.target.value)
                                }
                                maxLength={255}
                              />
                            </div>
                            <div className="field">
                              <label htmlFor="supplier-tax-id">
                                {t("stock.taxId")}
                              </label>
                              <input
                                id="supplier-tax-id"
                                value={supplierTaxId}
                                onChange={(event) =>
                                  setSupplierTaxId(
                                    formatTaxId(event.target.value),
                                  )
                                }
                                maxLength={18}
                                inputMode="numeric"
                                placeholder="00.000.000/0000-00"
                              />
                            </div>
                            <div className="field">
                              <div className="field-label-row">
                                <label htmlFor="total-amount">
                                  {t("stock.totalAmount")}
                                </label>
                                <InfoHint
                                  text={t("stock.totalAmountHint")}
                                  label={t("stock.totalAmountHintLabel")}
                                />
                              </div>
                              <input
                                id="total-amount"
                                inputMode="decimal"
                                value={totalAmount}
                                onChange={(event) =>
                                  setTotalAmount(event.target.value)
                                }
                                placeholder="0,00"
                              />
                              <span className="muted-small">
                                {t("stock.totalAmountHelper")}
                              </span>
                            </div>
                            <div className="field">
                              <label htmlFor="payment-method">
                                {t("stock.payment")}
                              </label>
                              <select
                                id="payment-method"
                                value={paymentMethod}
                                onChange={(event) =>
                                  setPaymentMethod(
                                    event.target
                                      .value as NonNullable<
                                      StockMovement["payment_method"]
                                    >,
                                  )
                                }
                              >
                                <option value="">
                                  {t("stock.paymentUnset")}
                                </option>
                                <option value="CASH">
                                  {t("stock.payment.CASH")}
                                </option>
                                <option value="PIX">
                                  {t("stock.payment.PIX")}
                                </option>
                                <option value="CARD">
                                  {t("stock.payment.CARD")}
                                </option>
                                <option value="TRANSFER">
                                  {t("stock.payment.TRANSFER")}
                                </option>
                                <option value="BOLETO">
                                  {t("stock.payment.BOLETO")}
                                </option>
                                <option value="OTHER">
                                  {t("stock.payment.OTHER")}
                                </option>
                              </select>
                            </div>
                          </div>
                          <div className="field">
                            <label htmlFor="access-key">
                              {t("stock.accessKey")}
                            </label>
                            <input
                              id="access-key"
                              inputMode="numeric"
                              value={accessKey}
                              onChange={(event) =>
                                setAccessKey(event.target.value)
                              }
                              maxLength={44}
                              placeholder={t("stock.accessKeyPlaceholder")}
                            />
                          </div>
                        </div>
                      ) : null}
                      <div className="row-actions">
                        <button
                          className="button"
                          type="submit"
                          disabled={saving}
                        >
                          {saving
                            ? t("stock.saving")
                            : editingMovement
                              ? t("stock.saveChanges")
                              : t("stock.registerMovement")}
                        </button>
                        {editingMovement ? (
                          <button
                            className="button button-ghost"
                            type="button"
                            disabled={saving}
                            onClick={() => {
                              resetMovementForm();
                              setError(null);
                            }}
                          >
                            {t("stock.cancelEdit")}
                          </button>
                        ) : null}
                      </div>
                    </form>

                    <div className="panel-title section-gap">
                      <h3>{t("stock.lastMovements")}</h3>
                      <span className="muted-small">{movements.length}</span>
                    </div>
                    {movements.length === 0 ? (
                      <p className="table-empty">
                        {t("stock.noMovements")}
                      </p>
                    ) : (
                      <div className="movement-list">
                        {movements.map((movement) => (
                          <article
                            className="movement-card"
                            key={movement.id}
                          >
                            <div className="movement-card-head">
                              <span className="pill">
                                {t(MOVEMENT_LABEL_KEY[movement.kind])}
                              </span>
                              <strong>
                                {movement.quantity} {movingItem.unit}
                              </strong>
                              <span className="muted-small">
                                {formatIsoDate(movement.created_at)} ·{" "}
                                {formatTime(movement.created_at)}
                              </span>
                            </div>
                            <div className="muted-small">
                              {movementDocumentLabel(movement, t)}
                              {movement.total_amount
                                ? ` · ${formatPrice(movement.total_amount)}`
                                : ""}
                              {movement.supplier_name
                                ? ` · ${movement.supplier_name}`
                                : ""}
                            </div>
                            {movement.reason ? (
                              <div className="movement-card-reason">
                                {movement.reason}
                              </div>
                            ) : null}
                            <div className="row-actions movement-card-actions">
                              <button
                                className="button button-ghost button-small"
                                type="button"
                                disabled={saving}
                                onClick={() => startEditMovement(movement)}
                              >
                                {t("stock.edit")}
                              </button>
                              <button
                                className="button button-ghost button-small button-danger"
                                type="button"
                                disabled={saving}
                                onClick={() =>
                                  void handleDeleteMovement(movement)
                                }
                              >
                                {t("stock.delete")}
                              </button>
                            </div>
                          </article>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <form onSubmit={handleSave}>
                    <div className="field">
                      <div className="field-label-row">
                        <label htmlFor="item-kind">
                          {t("stock.itemType")}
                        </label>
                        <InfoHint
                          text={t("stock.itemTypeHint")}
                          label={t("stock.itemTypeHintLabel")}
                        />
                      </div>
                      <select
                        id="item-kind"
                        value={kind}
                        onChange={(event) =>
                          setKind(event.target.value as InventoryItem["kind"])
                        }
                      >
                        <option value="PRODUCT">
                          {t("stock.productOption")}
                        </option>
                        <option value="SUPPLY">
                          {t("stock.supplyOption")}
                        </option>
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="item-name">{t("stock.name")}</label>
                      <input
                        id="item-name"
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        required
                        maxLength={255}
                      />
                    </div>
                    <div className="field">
                      <div className="field-label-row">
                        <label htmlFor="item-sku">
                          {t("stock.sku")}
                        </label>
                        <InfoHint
                          text={t("stock.skuHint")}
                          label={t("stock.skuHintLabel")}
                        />
                      </div>
                      <input
                        id="item-sku"
                        value={sku}
                        onChange={(event) => setSku(event.target.value)}
                        maxLength={64}
                        placeholder={t("stock.skuPlaceholder")}
                      />
                    </div>
                    <div className="form-grid">
                      <div className="field">
                        <label htmlFor="item-unit">
                          {t("stock.unit")}
                        </label>
                        <input
                          id="item-unit"
                          value={unit}
                          onChange={(event) => setUnit(event.target.value)}
                          required
                          maxLength={20}
                        />
                      </div>
                      <div className="field">
                        <div className="field-label-row">
                          <label htmlFor="item-quantity">
                            {t("stock.initialQuantity")}
                          </label>
                          <InfoHint
                            text={t("stock.initialQuantityHint")}
                            label={t("stock.initialQuantityHintLabel")}
                          />
                        </div>
                        <input
                          id="item-quantity"
                          inputMode="decimal"
                          value={quantity}
                          onChange={(event) =>
                            setQuantity(event.target.value)
                          }
                          disabled={Boolean(editing)}
                          required
                        />
                      </div>
                      <div className="field">
                        <div className="field-label-row">
                          <label htmlFor="item-min">
                            {t("stock.minQuantity")}
                          </label>
                          <InfoHint
                            text={t("stock.minQuantityHint")}
                            label={t("stock.minQuantityHintLabel")}
                          />
                        </div>
                        <input
                          id="item-min"
                          inputMode="decimal"
                          value={minQuantity}
                          onChange={(event) =>
                            setMinQuantity(event.target.value)
                          }
                          required
                        />
                      </div>
                      <div className="field">
                        <div className="field-label-row">
                          <label htmlFor="item-cost">
                            {t("stock.unitCost")}
                          </label>
                          <InfoHint
                            text={t("stock.unitCostHint")}
                            label={t("stock.unitCostHintLabel")}
                          />
                        </div>
                        <input
                          id="item-cost"
                          inputMode="decimal"
                          value={unitCost}
                          onChange={(event) =>
                            setUnitCost(event.target.value)
                          }
                          required
                        />
                      </div>
                      <div className="field">
                        <div className="field-label-row">
                          <label htmlFor="item-sale-price">
                            {t("stock.salePrice")}
                          </label>
                          <InfoHint
                            text={t("stock.salePriceHint")}
                            label={t("stock.salePriceHintLabel")}
                          />
                        </div>
                        <input
                          id="item-sale-price"
                          inputMode="decimal"
                          value={salePrice}
                          onChange={(event) =>
                            setSalePrice(event.target.value)
                          }
                          required
                        />
                        <span className="muted-small">
                          {t("stock.salePriceHelper")}
                        </span>
                      </div>
                      <div className="field">
                        <div className="field-label-row">
                          <label htmlFor="item-commission-percentage">
                            {t("stock.commissionPercentage")}
                          </label>
                          <InfoHint
                            text={t("stock.commissionPercentageHint")}
                            label={t("stock.commissionPercentageHintLabel")}
                          />
                        </div>
                        <input
                          id="item-commission-percentage"
                          inputMode="decimal"
                          value={commissionPercentage}
                          onChange={(event) =>
                            setCommissionPercentage(event.target.value)
                          }
                          placeholder={t("stock.commissionPlaceholder")}
                        />
                      </div>
                      <div className="field">
                        <div className="field-label-row">
                          <label htmlFor="item-commission-base">
                            {t("stock.commissionBase")}
                          </label>
                          <InfoHint
                            text={t("stock.commissionBaseHint")}
                            label={t("stock.commissionBaseHintLabel")}
                          />
                        </div>
                        <select
                          id="item-commission-base"
                          value={commissionBase}
                          onChange={(event) =>
                            setCommissionBase(
                              event.target.value as "GROSS" | "NET",
                            )
                          }
                        >
                          <option value="GROSS">
                            {t("stock.baseGross")}
                          </option>
                          <option value="NET">
                            {t("stock.baseNet")}
                          </option>
                        </select>
                      </div>
                    </div>
                    <div className="checkbox-field">
                      <input
                        id="item-active"
                        type="checkbox"
                        checked={active}
                        onChange={(event) => setActive(event.target.checked)}
                      />
                      <label htmlFor="item-active">
                        {t("stock.itemActive")}
                      </label>
                    </div>
                    <button className="button" type="submit" disabled={saving}>
                      {saving
                        ? t("stock.saving")
                        : editing
                          ? t("stock.saveChanges")
                          : t("stock.createItem")}
                    </button>
                    {editing ? (
                      <p className="muted-small">
                        {t("stock.balanceNote")}
                      </p>
                    ) : (
                      <p className="muted-small">
                        {t("stock.invoiceNote")}
                      </p>
                    )}
                  </form>
                )}
              </section>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}

"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { AppShell } from "@/components/app-shell";
import { useI18n } from "@/components/i18n-provider";
import {
  ApiError,
  addLgpdConsent,
  createMedicalRecord,
  deleteAttachment,
  getAttachmentUrl,
  getClient,
  getClientCredits,
  getClientCreditUsages,
  getMedicalRecords,
  getMe,
  presignAttachment,
  applyClientCredit,
  updateClient,
  type Client,
  type ClientCredit,
  type ClientCreditUsage,
  type MedicalRecord,
  type Me,
} from "@/lib/api";
import { formatDateOnly, formatIsoDate } from "@/lib/agenda";
import { supportsMedicalRecords } from "@/lib/profiles";
import { formatPrice } from "@/lib/public";

function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function MedicalRecordPage() {
  const { t } = useI18n();
  const params = useParams<{ id: string }>();
  const clientId = Array.isArray(params.id) ? params.id[0] : params.id;
  const [client, setClient] = useState<Client | null>(null);
  const [records, setRecords] = useState<MedicalRecord[]>([]);
  const [role, setRole] = useState<Me["role"] | null>(null);
  const [businessProfile, setBusinessProfile] =
    useState<Me["business_profile"]>("GENERAL");
  const [credits, setCredits] = useState<ClientCredit[]>([]);
  const [creditUsages, setCreditUsages] = useState<ClientCreditUsage[]>([]);
  const [selectedCreditId, setSelectedCreditId] = useState("");
  const [creditAmount, setCreditAmount] = useState("0.00");
  const [creditNote, setCreditNote] = useState("");
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [preferenceBusy, setPreferenceBusy] = useState<string | null>(null);
  const [attachmentBusy, setAttachmentBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadRecords = useCallback(async () => {
    if (!clientId) return;
    setRecords(await getMedicalRecords(clientId));
  }, [clientId]);

  useEffect(() => {
    if (!clientId) return;
    let active = true;
    Promise.all([getClient(clientId), getMedicalRecords(clientId), getMe()])
      .then(([clientData, recordsData, me]) => {
        if (!active) return;
        setClient(clientData);
        setRecords(recordsData);
        setRole(me.role);
        setBusinessProfile(me.business_profile);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof ApiError
              ? err.message
              : t("ops.clients.detail.loadError"),
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [clientId, t]);

  useEffect(() => {
    if (!clientId || (role !== "OWNER" && role !== "ADMIN")) return;
    let active = true;
    Promise.all([
      getClientCredits(clientId),
      getClientCreditUsages(clientId),
    ])
      .then(([creditData, usageData]) => {
        if (!active) return;
        setCredits(creditData);
        setCreditUsages(usageData);
        const available = creditData.find((item) => item.is_available);
        if (available) {
          setSelectedCreditId(available.id);
          setCreditAmount(available.remaining_amount);
        }
      })
      .catch(() => {
        // Créditos são opcionais no prontuário.
      });
    return () => {
      active = false;
    };
  }, [clientId, role]);

  async function handleCreateRecord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!clientId) return;
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      await createMedicalRecord(clientId, {
        title: title.trim(),
        notes: notes.trim(),
      });
      setTitle("");
      setNotes("");
      await loadRecords();
      setNotice(t("ops.clients.detail.recordSaved"));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("ops.clients.detail.saveRecordError"),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleTogglePreference(
    field: "whatsapp_opt_in" | "automation_paused",
  ) {
    if (!clientId || !client) return;
    setError(null);
    setNotice(null);
    setPreferenceBusy(field);
    try {
      const changes =
        field === "whatsapp_opt_in"
          ? { whatsapp_opt_in: !client.whatsapp_opt_in }
          : { automation_paused: !client.automation_paused };
      const updated = await updateClient(clientId, changes);
      setClient(updated);
      setNotice(t("ops.clients.detail.preferencesUpdated"));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("ops.clients.detail.updatePrefsError"),
      );
    } finally {
      setPreferenceBusy(null);
    }
  }

  async function handleConsent() {
    if (!clientId) return;
    setError(null);
    setNotice(null);
    try {
      await addLgpdConsent(clientId, {
        terms_version: "v1",
        purposes: ["health_data", "appointment_management"],
      });
      setNotice(t("ops.clients.detail.consentSaved"));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("ops.clients.detail.consentError"),
      );
    }
  }

  async function handleAttachment(record: MedicalRecord, file: File) {
    if (!clientId) return;
    setAttachmentBusy(record.id);
    setError(null);
    setNotice(null);
    try {
      const presign = await presignAttachment(clientId, record.id, {
        filename: file.name,
        content_type: file.type || "application/octet-stream",
        size_bytes: file.size,
      });
      const upload = await fetch(presign.upload_url, {
        method: "PUT",
        headers: { "Content-Type": file.type || "application/octet-stream" },
        body: file,
      });
      if (!upload.ok) {
        throw new Error(t("ops.clients.detail.uploadError"));
      }
      await loadRecords();
      setNotice(t("ops.clients.detail.attached"));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : t("ops.clients.detail.attachError"),
      );
    } finally {
      setAttachmentBusy(null);
    }
  }

  async function openAttachment(
    record: MedicalRecord,
    attachmentId: string,
  ) {
    if (!clientId) return;
    setError(null);
    try {
      const data = await getAttachmentUrl(clientId, record.id, attachmentId);
      window.open(data.url, "_blank", "noopener,noreferrer");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("ops.clients.detail.openAttachmentError"),
      );
    }
  }

  async function downloadAttachment(
    record: MedicalRecord,
    attachmentId: string,
    filename: string,
  ) {
    if (!clientId) return;
    setError(null);
    setAttachmentBusy(record.id);
    try {
      const data = await getAttachmentUrl(clientId, record.id, attachmentId);
      const response = await fetch(data.url, { cache: "no-store" });
      if (!response.ok)
        throw new Error(t("ops.clients.detail.downloadError"));
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (err) {
      try {
        const data = await getAttachmentUrl(clientId, record.id, attachmentId);
        window.open(data.url, "_blank", "noopener,noreferrer");
      } catch {
        setError(
          err instanceof ApiError
            ? err.message
            : t("ops.clients.detail.downloadError"),
        );
      }
    } finally {
      setAttachmentBusy(null);
    }
  }

  async function handleDeleteAttachment(
    record: MedicalRecord,
    attachmentId: string,
    filename: string,
  ) {
    if (!clientId) return;
    if (
      !window.confirm(
        t("ops.clients.detail.deleteAttachmentConfirm", { filename }),
      )
    )
      return;
    setError(null);
    setNotice(null);
    setAttachmentBusy(record.id);
    try {
      await deleteAttachment(clientId, record.id, attachmentId);
      await loadRecords();
      setNotice(t("ops.clients.detail.attachmentDeleted"));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("ops.clients.detail.deleteAttachmentError"),
      );
    } finally {
      setAttachmentBusy(null);
    }
  }

  async function handleUseCredit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!clientId || !selectedCreditId) return;
    setError(null);
    setNotice(null);
    try {
      await applyClientCredit(clientId, selectedCreditId, {
        amount: creditAmount,
        note: creditNote.trim() || null,
      });
      const [creditData, usageData] = await Promise.all([
        getClientCredits(clientId),
        getClientCreditUsages(clientId),
      ]);
      setCredits(creditData);
      setCreditUsages(usageData);
      setCreditNote("");
      const available = creditData.find((item) => item.is_available);
      if (available) {
        setSelectedCreditId(available.id);
        setCreditAmount(available.remaining_amount);
      } else {
        setSelectedCreditId("");
        setCreditAmount("0.00");
      }
      setNotice(t("ops.clients.detail.creditApplied"));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("ops.clients.detail.applyCreditError"),
      );
    }
  }

  const isManager = role === "OWNER" || role === "ADMIN";
  const medicalEnabled = supportsMedicalRecords(businessProfile);

  if (loading) {
    return (
      <AppShell>
        <div className="page">
          <p className="table-empty">{t("ops.clients.detail.loading")}</p>
        </div>
      </AppShell>
    );
  }

  if (!client) {
    return (
      <AppShell>
        <div className="page">
          <p className="error">
            {error ?? t("ops.clients.detail.notFound")}
          </p>
          <Link className="button button-ghost" href="/clientes">
            {t("ops.clients.detail.backToClients")}
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="page">
        <header className="page-header">
          <div>
            <div className="muted-small">
              <Link href="/clientes">
                {t("ops.clients.detail.breadcrumbClients")}
              </Link>{" "}
              / {t("ops.clients.detail.breadcrumbRecord")}
            </div>
            <h1>{client.full_name}</h1>
            <p>
              {client.phone}
              {client.email ? ` · ${client.email}` : ""} ·{" "}
              {t("ops.clients.detail.score", { score: client.score })}
              {client.is_blocked
                ? ` · ${t("ops.clients.detail.blocked")}`
                : ""}
            </p>
          </div>
          <div className="page-actions">
            <button
              className="button button-ghost button-small"
              type="button"
              onClick={handleConsent}
            >
              {t("ops.clients.detail.registerConsent")}
            </button>
            <Link className="button button-ghost button-small" href="/clientes">
              {t("common.back")}
            </Link>
          </div>
        </header>

        {error ? <p className="error">{error}</p> : null}
        {notice ? <p className="public-notice">{notice}</p> : null}

        <section className="panel">
          <div className="panel-title">
            <div>
              <h2>{t("ops.clients.detail.clientDataTitle")}</h2>
              <span className="muted-small">
                {t("ops.clients.detail.clientDataSubtitle")}
              </span>
            </div>
          </div>
          <div className="client-profile-grid">
            <div>
              <span>{t("ops.clients.detail.birthDate")}</span>
              <strong>
                {client.birth_date
                  ? formatDateOnly(client.birth_date)
                  : t("ops.clients.detail.birthDateNotProvided")}
              </strong>
            </div>
            <div>
              <span>{t("ops.clients.detail.address")}</span>
              <strong>
                {[
                  client.address_street,
                  client.address_number,
                  client.address_complement,
                  client.address_neighborhood,
                  client.address_city,
                  client.address_state,
                  client.address_zip,
                ]
                  .filter(Boolean)
                  .join(", ") || t("ops.clients.detail.addressNotProvided")}
              </strong>
            </div>
            <div className="client-profile-notes">
              <span>{t("ops.clients.detail.notes")}</span>
              <strong>
                {client.notes?.trim() || t("ops.clients.detail.noNotes")}
              </strong>
            </div>
          </div>

          {isManager ? (
            <div className="client-preferences">
              <h3 className="form-section-title">
                {t("ops.clients.detail.automationTitle")}
              </h3>
              <div className="client-preference-list">
                <div className="client-preference-row">
                  <div>
                    <strong>
                      {t("ops.clients.detail.whatsappMessages")}
                    </strong>
                    <span>
                      {client.whatsapp_opt_in
                        ? t("ops.clients.detail.optInActive")
                        : t("ops.clients.detail.optOutActive")}
                    </span>
                  </div>
                  <button
                    className={`button button-ghost button-small ${
                      client.whatsapp_opt_in ? "button-active" : ""
                    }`}
                    type="button"
                    disabled={preferenceBusy !== null}
                    onClick={() => handleTogglePreference("whatsapp_opt_in")}
                  >
                    {preferenceBusy === "whatsapp_opt_in"
                      ? t("common.saving")
                      : client.whatsapp_opt_in
                        ? t("ops.clients.detail.activateOptOut")
                        : t("ops.clients.detail.activateOptIn")}
                  </button>
                </div>
                <div className="client-preference-row">
                  <div>
                    <strong>
                      {t("ops.clients.detail.automationPausedLabel")}
                    </strong>
                    <span>
                      {client.automation_paused
                        ? t("ops.clients.detail.automationPausedState")
                        : t("ops.clients.detail.automationActiveState")}
                    </span>
                  </div>
                  <button
                    className={`button button-ghost button-small ${
                      client.automation_paused ? "button-active" : ""
                    }`}
                    type="button"
                    disabled={preferenceBusy !== null}
                    onClick={() =>
                      handleTogglePreference("automation_paused")
                    }
                  >
                    {preferenceBusy === "automation_paused"
                      ? t("common.saving")
                      : client.automation_paused
                        ? t("ops.clients.detail.resumeAutomation")
                        : t("ops.clients.detail.pauseAutomation")}
                  </button>
                </div>
              </div>
              <p className="muted-small">
                {t("ops.clients.detail.auditNote")}
              </p>
            </div>
          ) : null}
        </section>

        {medicalEnabled ? (
          <div className="admin-grid">
            <section className="panel">
              <div className="panel-title">
                <h2>{t("ops.clients.detail.clinicalEvolutionTitle")}</h2>
                <span className="muted-small">
                  {t("ops.clients.detail.recordsCount", {
                    count: records.length,
                  })}
                </span>
              </div>
            {records.length === 0 ? (
              <p className="table-empty">
                {t("ops.clients.detail.noRecords")}
              </p>
            ) : (
              records.map((record) => (
                <article className="medical-record" key={record.id}>
                  <div className="panel-title">
                    <div>
                      <strong>{record.title}</strong>
                      <div className="muted-small">
                        {formatIsoDate(record.created_at)}
                      </div>
                    </div>
                  </div>
                  <p className="medical-notes">{record.notes}</p>

                  {record.attachments.length > 0 ? (
                    <ul className="attachment-list">
                      {record.attachments.map((attachment) => (
                        <li key={attachment.id}>
                          <span>
                            {attachment.filename}
                            <small> · {fileSize(attachment.size_bytes)}</small>
                          </span>
                          <div className="row-actions">
                            <button
                              className="button button-ghost button-small"
                              type="button"
                              onClick={() =>
                                openAttachment(record, attachment.id)
                              }
                            >
                              {t("ops.clients.detail.open")}
                            </button>
                            <button
                              className="button button-ghost button-small"
                              type="button"
                              disabled={attachmentBusy === record.id}
                              onClick={() =>
                                downloadAttachment(
                                  record,
                                  attachment.id,
                                  attachment.filename,
                                )
                              }
                            >
                              {t("ops.clients.detail.download")}
                            </button>
                            {isManager ? (
                              <button
                                className="button button-ghost button-small button-danger"
                                type="button"
                                disabled={attachmentBusy === record.id}
                                onClick={() =>
                                  handleDeleteAttachment(
                                    record,
                                    attachment.id,
                                    attachment.filename,
                                  )
                                }
                              >
                                {t("ops.clients.detail.delete")}
                              </button>
                            ) : null}
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : null}

                  <label className="attachment-upload">
                    {attachmentBusy === record.id
                      ? t("ops.clients.detail.sending")
                      : t("ops.clients.detail.attachFile")}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,application/pdf"
                      disabled={attachmentBusy === record.id}
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (file) void handleAttachment(record, file);
                        event.target.value = "";
                      }}
                    />
                  </label>
                </article>
              ))
            )}
          </section>

          <section className="panel">
            <div className="panel-title">
              <h2>{t("ops.clients.detail.newEvolutionTitle")}</h2>
            </div>
            <form onSubmit={handleCreateRecord}>
              <div className="field">
                <label htmlFor="record-title">
                  {t("ops.clients.detail.recordTitle")}
                </label>
                <input
                  id="record-title"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder={t(
                    "ops.clients.detail.recordTitlePlaceholder",
                  )}
                  required
                  maxLength={255}
                />
              </div>
              <div className="field">
                <label htmlFor="record-notes">
                  {t("ops.clients.detail.recordNotes")}
                </label>
                <textarea
                  id="record-notes"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  required
                  rows={6}
                  maxLength={10000}
                />
              </div>
              <button className="button" type="submit" disabled={saving}>
                {saving
                  ? t("common.saving")
                  : t("ops.clients.detail.saveRecord")}
              </button>
            </form>
            <p className="muted-small medical-note-help">
              {t("ops.clients.detail.medicalHelp")}
            </p>
          </section>
          </div>
        ) : (
          <section className="panel">
            <div className="panel-title">
              <h2>{t("ops.clients.detail.medicalDisabledTitle")}</h2>
            </div>
            <p className="subtitle">
              {t("ops.clients.detail.medicalDisabledText")}
            </p>
          </section>
        )}

        {isManager ? (
          <section className="panel section-gap">
            <div className="panel-title">
              <h2>{t("ops.clients.detail.creditsTitle")}</h2>
              <span className="muted-small">
                {t("ops.clients.detail.creditsAvailableCount", {
                  count: credits.filter((item) => item.is_available).length,
                })}
              </span>
            </div>
            {credits.length === 0 ? (
              <p className="table-empty">
                {t("ops.clients.detail.noCredits")}
              </p>
            ) : (
              <div className="admin-grid">
                <div>
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>{t("ops.clients.detail.colReason")}</th>
                          <th>{t("ops.clients.detail.colValue")}</th>
                          <th>{t("ops.clients.detail.colUsed")}</th>
                          <th>{t("ops.clients.detail.colBalance")}</th>
                          <th>{t("ops.clients.detail.colExpiry")}</th>
                          <th>{t("ops.clients.detail.colStatus")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {credits.map((credit) => (
                          <tr key={credit.id}>
                            <td>
                              <strong>{credit.reason}</strong>
                              <div className="muted-small">
                                {credit.reference}
                              </div>
                            </td>
                            <td className="price-cell">
                              {formatPrice(credit.amount)}
                            </td>
                            <td className="price-cell">
                              {formatPrice(credit.used_amount)}
                            </td>
                            <td className="price-cell">
                              {formatPrice(credit.remaining_amount)}
                            </td>
                            <td>{formatDateOnly(credit.expires_at)}</td>
                            <td>
                              <span
                                className={`pill ${
                                  credit.is_available
                                    ? "pill-active"
                                    : "pill-blocked"
                                }`}
                              >
                                {credit.is_available
                                  ? t("ops.clients.detail.creditAvailable")
                                  : t("ops.clients.detail.creditUnavailable")}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="panel-title section-gap">
                    <h3>{t("ops.clients.detail.usageHistoryTitle")}</h3>
                  </div>
                  {creditUsages.length === 0 ? (
                    <p className="table-empty">
                      {t("ops.clients.detail.noUsage")}
                    </p>
                  ) : (
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>{t("ops.clients.detail.colDate")}</th>
                            <th>{t("ops.clients.detail.colValue")}</th>
                            <th>{t("ops.clients.detail.colNote")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {creditUsages.map((usage) => (
                            <tr key={usage.id}>
                              <td>{formatIsoDate(usage.created_at)}</td>
                              <td className="price-cell">
                                {formatPrice(usage.amount)}
                              </td>
                              <td>{usage.note ?? "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <form onSubmit={handleUseCredit}>
                  <div className="field">
                    <label htmlFor="credit-select">
                      {t("ops.clients.detail.creditSelectLabel")}
                    </label>
                    <select
                      id="credit-select"
                      value={selectedCreditId}
                      onChange={(event) => {
                        setSelectedCreditId(event.target.value);
                        const credit = credits.find(
                          (item) => item.id === event.target.value,
                        );
                        setCreditAmount(credit?.remaining_amount ?? "0.00");
                      }}
                      required
                    >
                      <option value="">
                        {t("ops.clients.detail.selectPlaceholder")}
                      </option>
                      {credits
                        .filter((item) => item.is_available)
                        .map((credit) => (
                          <option key={credit.id} value={credit.id}>
                            {t("ops.clients.detail.creditOption", {
                              reason: credit.reason,
                              balance:
                                formatPrice(credit.remaining_amount) ?? "",
                            })}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="credit-amount">
                      {t("ops.clients.detail.creditAmountLabel")}
                    </label>
                    <input
                      id="credit-amount"
                      inputMode="decimal"
                      value={creditAmount}
                      onChange={(event) => setCreditAmount(event.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="credit-note">
                      {t("ops.clients.detail.creditNoteLabel")}
                    </label>
                    <input
                      id="credit-note"
                      value={creditNote}
                      onChange={(event) => setCreditNote(event.target.value)}
                      maxLength={1000}
                    />
                  </div>
                  <button
                    className="button"
                    type="submit"
                    disabled={!selectedCreditId}
                  >
                    {t("ops.clients.detail.applyCreditButton")}
                  </button>
                  <p className="muted-small">
                    {t("ops.clients.detail.creditHelp")}
                  </p>
                </form>
              </div>
            )}
          </section>
        ) : null}
      </div>
    </AppShell>
  );
}

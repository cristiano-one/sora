"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

import { AppShell } from "@/components/app-shell";
import { useI18n } from "@/components/i18n-provider";
import {
  ApiError,
  createClient,
  deleteClient,
  getClients,
  getMe,
  updateClient,
  type Client,
  type Me,
} from "@/lib/api";
import {
  birthDateToIso,
  formatBirthDate,
  formatPhone,
  formatState,
  formatZip,
  isoToBirthDate,
  isValidBirthDate,
} from "@/lib/masks";
import { supportsMedicalRecords } from "@/lib/profiles";

export default function ClientsPage() {
  const { t } = useI18n();
  const [me, setMe] = useState<Me | null>(null);
  const [clients, setClients] = useState<Client[]>([]);
  const [search, setSearch] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [zip, setZip] = useState("");
  const [street, setStreet] = useState("");
  const [addressNumber, setAddressNumber] = useState("");
  const [complement, setComplement] = useState("");
  const [neighborhood, setNeighborhood] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [notes, setNotes] = useState("");
  const [whatsappOptIn, setWhatsappOptIn] = useState(true);
  const [automationPaused, setAutomationPaused] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Client | null>(null);

  const isManager = me?.role === "OWNER" || me?.role === "ADMIN";

  const loadClients = useCallback(async () => {
    const data = await getClients();
    setClients(data);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([getMe(), getClients()])
      .then(([user, data]) => {
        if (!active) return;
        setMe(user);
        setClients(data);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof ApiError
              ? err.message
              : t("ops.clients.loadError"),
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

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return clients;
    return clients.filter(
      (client) =>
        client.full_name.toLowerCase().includes(term) ||
        client.phone.toLowerCase().includes(term),
    );
  }, [clients, search]);

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!isValidBirthDate(birthDate)) {
      setError(t("ops.clients.invalidBirthDate"));
      return;
    }
    setSaving(true);
    const birthIso = birthDate.trim() ? birthDateToIso(birthDate) : null;
    const address = {
      address_zip: zip.trim() || null,
      address_street: street.trim() || null,
      address_number: addressNumber.trim() || null,
      address_complement: complement.trim() || null,
      address_neighborhood: neighborhood.trim() || null,
      address_city: city.trim() || null,
      address_state: state.trim() || null,
      notes: notes.trim() || null,
    };
    try {
      if (editing) {
        await updateClient(editing.id, {
          full_name: fullName.trim(),
          phone: phone.trim(),
          email: email.trim() || null,
          birth_date: birthIso,
          ...address,
          whatsapp_opt_in: whatsappOptIn,
          automation_paused: automationPaused,
        });
      } else {
        await createClient({
          full_name: fullName.trim(),
          phone: phone.trim(),
          email: email.trim() || undefined,
          birth_date: birthIso,
          ...address,
          whatsapp_opt_in: whatsappOptIn,
          automation_paused: automationPaused,
        });
      }
      cancelEdit();
      await loadClients();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : t("ops.clients.saveError"),
      );
    } finally {
      setSaving(false);
    }
  }

  function startEdit(client: Client) {
    setEditing(client);
    setFullName(client.full_name);
    setPhone(formatPhone(client.phone));
    setEmail(client.email ?? "");
    setBirthDate(isoToBirthDate(client.birth_date));
    setZip(client.address_zip ?? "");
    setStreet(client.address_street ?? "");
    setAddressNumber(client.address_number ?? "");
    setComplement(client.address_complement ?? "");
    setNeighborhood(client.address_neighborhood ?? "");
    setCity(client.address_city ?? "");
    setState(client.address_state ?? "");
    setNotes(client.notes ?? "");
    setWhatsappOptIn(client.whatsapp_opt_in);
    setAutomationPaused(client.automation_paused);
    setError(null);
  }

  function cancelEdit() {
    setEditing(null);
    setFullName("");
    setPhone("");
    setEmail("");
    setBirthDate("");
    setZip("");
    setStreet("");
    setAddressNumber("");
    setComplement("");
    setNeighborhood("");
    setCity("");
    setState("");
    setNotes("");
    setWhatsappOptIn(true);
    setAutomationPaused(false);
  }

  async function handleDelete(client: Client) {
    if (
      !window.confirm(
        t("ops.clients.deleteConfirm", { name: client.full_name }),
      )
    )
      return;
    setError(null);
    try {
      await deleteClient(client.id);
      if (editing?.id === client.id) cancelEdit();
      await loadClients();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : t("ops.clients.deleteError"),
      );
    }
  }

  async function toggleBlock(client: Client) {
    setError(null);
    try {
      await updateClient(client.id, { is_blocked: !client.is_blocked });
      await loadClients();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : t("ops.clients.updateError"),
      );
    }
  }

  return (
    <AppShell>
      <div className="page">
        <header className="page-header">
          <div>
            <h1>{t("ops.clients.title")}</h1>
            <p>{t("ops.clients.subtitle")}</p>
          </div>
          <div className="page-actions">
            <input
              className="admin-search"
              aria-label={t("ops.clients.searchAria")}
              placeholder={t("ops.clients.searchPlaceholder")}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
        </header>

        {error ? <p className="error">{error}</p> : null}

        <div className={`admin-grid ${isManager ? "" : "admin-grid-wide"}`}>
          <section className="panel">
            <div className="panel-title">
              <h2>{t("ops.clients.baseTitle")}</h2>
              <span className="muted-small">
                {t("ops.clients.countOf", {
                  shown: filtered.length,
                  total: clients.length,
                })}
              </span>
            </div>
            {loading ? (
              <p className="table-empty">{t("common.loading")}</p>
            ) : filtered.length === 0 ? (
              <p className="table-empty">{t("ops.clients.empty")}</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t("ops.clients.colName")}</th>
                      <th>{t("ops.clients.colPhone")}</th>
                      <th>{t("ops.clients.colScore")}</th>
                      <th>{t("ops.clients.colStatus")}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((client) => (
                      <tr key={client.id}>
                        <td>
                          <strong>{client.full_name}</strong>
                          {client.email ? (
                            <div className="muted-small">{client.email}</div>
                          ) : null}
                          {client.address_city ? (
                            <div className="muted-small">
                              {client.address_city}
                              {client.address_state
                                ? `/${client.address_state}`
                                : ""}
                            </div>
                          ) : null}
                        </td>
                        <td>{client.phone}</td>
                        <td>{client.score}</td>
                        <td>
                          {client.is_blocked ? (
                            <span className="pill pill-blocked">
                              {t("ops.clients.statusBlocked")}
                            </span>
                          ) : (
                            <span className="pill pill-active">
                              {t("ops.clients.statusActive")}
                            </span>
                          )}
                        </td>
                        <td>
                          <div className="row-actions">
                            {me &&
                            supportsMedicalRecords(me.business_profile) ? (
                              <Link
                                className="button button-ghost button-small"
                                href={`/clientes/${client.id}`}
                              >
                                {t("ops.clients.medicalRecord")}
                              </Link>
                            ) : null}
                            {isManager ? (
                              <>
                                <button
                                  className="button button-ghost button-small"
                                  type="button"
                                  onClick={() => startEdit(client)}
                                >
                                  {t("ops.clients.edit")}
                                </button>
                                <button
                                  className="button button-ghost button-small"
                                  type="button"
                                  onClick={() => toggleBlock(client)}
                                >
                                  {client.is_blocked
                                    ? t("ops.clients.unblock")
                                    : t("ops.clients.block")}
                                </button>
                                <button
                                  className="button button-ghost button-small button-danger"
                                  type="button"
                                  onClick={() => handleDelete(client)}
                                >
                                  {t("ops.clients.delete")}
                                </button>
                              </>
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

          {isManager ? (
            <section className="panel">
              <div className="panel-title">
                <h2>
                  {editing
                    ? t("ops.clients.editTitle")
                    : t("ops.clients.newTitle")}
                </h2>
                {editing ? (
                  <button
                    className="button button-ghost button-small"
                    type="button"
                    onClick={cancelEdit}
                  >
                    {t("ops.clients.cancelEdit")}
                  </button>
                ) : null}
              </div>
              <form onSubmit={handleSave}>
                <div className="field">
                  <label htmlFor="client-name">
                    {t("ops.clients.fullName")}
                  </label>
                  <input
                    id="client-name"
                    value={fullName}
                    onChange={(event) => setFullName(event.target.value)}
                    required
                    maxLength={255}
                  />
                </div>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="client-phone">
                      {t("ops.clients.phone")}
                    </label>
                    <input
                      id="client-phone"
                      value={phone}
                      onChange={(event) =>
                        setPhone(formatPhone(event.target.value))
                      }
                      placeholder={t("ops.clients.phonePlaceholder")}
                      inputMode="tel"
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="client-email">
                      {t("ops.clients.emailOptional")}
                    </label>
                    <input
                      id="client-email"
                      type="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="client-birth">
                      {t("ops.clients.birthDate")}
                    </label>
                    <input
                      id="client-birth"
                      value={birthDate}
                      onChange={(event) =>
                        setBirthDate(formatBirthDate(event.target.value))
                      }
                      placeholder={t("ops.clients.birthDatePlaceholder")}
                      inputMode="numeric"
                      maxLength={10}
                    />
                  </div>
                </div>

                <h3 className="form-section-title">
                  {t("ops.clients.addressSection")}
                </h3>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="client-zip">{t("ops.clients.zip")}</label>
                    <input
                      id="client-zip"
                      value={zip}
                      onChange={(event) => setZip(formatZip(event.target.value))}
                      placeholder={t("ops.clients.zipPlaceholder")}
                      inputMode="numeric"
                      maxLength={9}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="client-street">
                      {t("ops.clients.street")}
                    </label>
                    <input
                      id="client-street"
                      value={street}
                      onChange={(event) => setStreet(event.target.value)}
                      maxLength={255}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="client-number">
                      {t("ops.clients.number")}
                    </label>
                    <input
                      id="client-number"
                      value={addressNumber}
                      onChange={(event) => setAddressNumber(event.target.value)}
                      maxLength={20}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="client-complement">
                      {t("ops.clients.complement")}
                    </label>
                    <input
                      id="client-complement"
                      value={complement}
                      onChange={(event) => setComplement(event.target.value)}
                      maxLength={120}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="client-neighborhood">
                      {t("ops.clients.neighborhood")}
                    </label>
                    <input
                      id="client-neighborhood"
                      value={neighborhood}
                      onChange={(event) => setNeighborhood(event.target.value)}
                      maxLength={120}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="client-city">{t("ops.clients.city")}</label>
                    <input
                      id="client-city"
                      value={city}
                      onChange={(event) => setCity(event.target.value)}
                      maxLength={120}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="client-state">
                      {t("ops.clients.state")}
                    </label>
                    <input
                      id="client-state"
                      value={state}
                      onChange={(event) =>
                        setState(formatState(event.target.value))
                      }
                      placeholder={t("ops.clients.statePlaceholder")}
                      maxLength={2}
                    />
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="client-notes">
                    {t("ops.clients.notes")}
                  </label>
                  <textarea
                    id="client-notes"
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    rows={3}
                    maxLength={5000}
                    placeholder={t("ops.clients.notesPlaceholder")}
                  />
                </div>

                <h3 className="form-section-title">
                  {t("ops.clients.automationSection")}
                </h3>
                <label className="checkbox-field">
                  <input
                    type="checkbox"
                    checked={whatsappOptIn}
                    onChange={(event) =>
                      setWhatsappOptIn(event.target.checked)
                    }
                  />
                  <span>{t("ops.clients.optInLabel")}</span>
                </label>
                <label className="checkbox-field">
                  <input
                    type="checkbox"
                    checked={automationPaused}
                    onChange={(event) =>
                      setAutomationPaused(event.target.checked)
                    }
                  />
                  <span>{t("ops.clients.pauseLabel")}</span>
                </label>

                <button className="button" type="submit" disabled={saving}>
                  {saving
                    ? t("common.saving")
                    : editing
                      ? t("ops.clients.saveChanges")
                      : t("ops.clients.createButton")}
                </button>
              </form>
            </section>
          ) : null}
        </div>
      </div>
    </AppShell>
  );
}

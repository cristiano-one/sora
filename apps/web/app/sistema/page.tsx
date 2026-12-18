"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import { useI18n } from "@/components/i18n-provider";
import { formatIsoDate } from "@/lib/agenda";
import {
  BUSINESS_PROFILES,
  profileOption,
  type BusinessProfile,
} from "@/lib/profiles";
import {
  getSystemTenants,
  getSystemToken,
  setSystemToken,
  systemLogin,
  systemLogout,
  updateSystemProfile,
  type SystemTenant,
} from "@/lib/system-api";

export default function SystemConsolePage() {
  const { t } = useI18n();
  const [authenticated, setAuthenticated] = useState(false);
  const [password, setPassword] = useState("");
  const [tenants, setTenants] = useState<SystemTenant[]>([]);
  const [drafts, setDrafts] = useState<Record<string, BusinessProfile>>({});
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadTenants = useCallback(async () => {
    const data = await getSystemTenants();
    setTenants(data);
    setDrafts(
      Object.fromEntries(
        data.map((tenant) => [tenant.id, tenant.business_profile]),
      ),
    );
  }, []);

  useEffect(() => {
    let active = true;
    if (!getSystemToken()) {
      setLoading(false);
      return;
    }
    loadTenants()
      .then(() => {
        if (active) setAuthenticated(true);
      })
      .catch(() => {
        if (active) setSystemToken(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadTenants]);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await systemLogin(password);
      await loadTenants();
      setPassword("");
      setAuthenticated(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t("system.authError"),
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleLogout() {
    await systemLogout();
    setAuthenticated(false);
    setTenants([]);
    setDrafts({});
  }

  async function handleSave(tenant: SystemTenant) {
    const profile = drafts[tenant.id];
    if (!profile || profile === tenant.business_profile) return;
    setSavingId(tenant.id);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateSystemProfile(tenant.id, profile);
      setTenants((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      setDrafts((current) => ({
        ...current,
        [tenant.id]: updated.business_profile,
      }));
      const option = profileOption(profile);
      setNotice(
        t("system.profileUpdated", {
          name: tenant.name,
          profile: t(
            `signup.profile.${option.value}.label`,
            undefined,
            option.label,
          ),
        }),
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t("system.saveError"),
      );
    } finally {
      setSavingId(null);
    }
  }

  if (loading) {
    return (
      <main className="shell">
        <section className="card">
          <p className="subtitle">{t("system.loading")}</p>
        </section>
      </main>
    );
  }

  if (!authenticated) {
    return (
      <main className="shell">
        <section className="card">
          <div className="brand">
            <span className="brand-mark">S</span>
            <div>
              <div className="brand-name">Sora Studio</div>
              <div className="brand-tag">{t("system.providerConsole")}</div>
            </div>
          </div>
          <h1>{t("system.title")}</h1>
          <p className="subtitle">{t("system.subtitle")}</p>
          {error ? <p className="error">{error}</p> : null}
          <form onSubmit={handleLogin}>
            <div className="field">
              <label htmlFor="master-password">
                {t("system.masterPassword")}
              </label>
              <input
                id="master-password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                required
              />
            </div>
            <button className="button" type="submit">
              {t("system.loginSubmit")}
            </button>
          </form>
        </section>
      </main>
    );
  }

  return (
    <main className="system-shell">
      <header className="system-header">
        <div>
          <span className="badge">{t("system.providerConsole")}</span>
          <h1>{t("system.profilesTitle")}</h1>
          <p className="muted-small">{t("system.profilesSubtitle")}</p>
        </div>
        <button
          className="button button-ghost button-small"
          type="button"
          onClick={handleLogout}
        >
          {t("system.logout")}
        </button>
      </header>

      {error ? <p className="error">{error}</p> : null}
      {notice ? <p className="public-notice">{notice}</p> : null}

      <section className="system-grid">
        {tenants.map((tenant) => {
          const selected = drafts[tenant.id] ?? tenant.business_profile;
          const option = profileOption(selected);
          return (
            <article className="panel" key={tenant.id}>
              <div className="panel-title">
                <div>
                  <h2>{tenant.name}</h2>
                  <span className="muted-small">
                    {tenant.slug} ·{" "}
                    {t(
                      `system.taxRegime.${tenant.tax_regime}`,
                      undefined,
                      tenant.tax_regime,
                    )}{" "}
                    ·{" "}
                    {t("system.createdAt", {
                      date: formatIsoDate(tenant.created_at),
                    })}
                  </span>
                </div>
                <span
                  className={`pill ${
                    tenant.is_active ? "pill-active" : "pill-blocked"
                  }`}
                >
                  {tenant.is_active
                    ? t("system.active")
                    : t("system.inactive")}
                </span>
              </div>

              <div className="field">
                <label htmlFor={`profile-${tenant.id}`}>
                  {t("system.businessProfile")}
                </label>
                <select
                  id={`profile-${tenant.id}`}
                  value={selected}
                  onChange={(event) =>
                    setDrafts((current) => ({
                      ...current,
                      [tenant.id]: event.target.value as BusinessProfile,
                    }))
                  }
                >
                  {BUSINESS_PROFILES.map((item) => (
                    <option key={item.value} value={item.value}>
                      {t(
                        `signup.profile.${item.value}.label`,
                        undefined,
                        item.label,
                      )}
                    </option>
                  ))}
                </select>
              </div>

              <div className="system-profile-preview">
                <strong>
                  {t(
                    `signup.profile.${option.value}.label`,
                    undefined,
                    option.label,
                  )}
                </strong>
                <p>
                  {t(
                    `signup.profile.${option.value}.description`,
                    undefined,
                    option.description,
                  )}
                </p>
                <span
                  className={`pill ${
                    option.medicalRecords ? "pill-active" : ""
                  }`}
                >
                  {option.medicalRecords
                    ? t("system.medicalRecordsEnabled")
                    : t("system.noMedicalRecords")}
                </span>
              </div>

              <button
                className="button button-small"
                type="button"
                disabled={
                  savingId === tenant.id ||
                  selected === tenant.business_profile
                }
                onClick={() => handleSave(tenant)}
              >
                {savingId === tenant.id
                  ? t("system.saving")
                  : t("system.saveProfile")}
              </button>
            </article>
          );
        })}
      </section>
    </main>
  );
}

"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

import { useI18n } from "@/components/i18n-provider";
import { ApiError, forgotPassword } from "@/lib/api";

export default function ForgotPasswordPage() {
  const { t } = useI18n();
  const [tenantSlug, setTenantSlug] = useState("");
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    setLoading(true);
    try {
      const result = await forgotPassword({
        tenant_slug: tenantSlug.trim(),
        email: email.trim(),
      });
      setMessage(result.message);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("recovery.requestError"),
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="shell">
      <section className="card">
        <div className="brand">
          <span className="brand-mark">S</span>
          <div>
            <div className="brand-name">Sora Studio</div>
            <div className="brand-tag">{t("recovery.brandTag")}</div>
          </div>
        </div>
        <h1>{t("recovery.title")}</h1>
        <p className="subtitle">{t("recovery.subtitle")}</p>

        {error ? <p className="error">{error}</p> : null}
        {message ? <p className="public-notice">{message}</p> : null}

        <form onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="forgot-tenant">{t("auth.clinic")}</label>
            <input
              id="forgot-tenant"
              value={tenantSlug}
              onChange={(event) => setTenantSlug(event.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="forgot-email">{t("auth.email")}</label>
            <input
              id="forgot-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              required
            />
          </div>
          <button className="button" type="submit" disabled={loading}>
            {loading ? t("recovery.sending") : t("recovery.sendLink")}
          </button>
        </form>

        <p className="muted-small">
          <Link href="/login">{t("auth.backToLogin")}</Link>
        </p>
      </section>
    </main>
  );
}

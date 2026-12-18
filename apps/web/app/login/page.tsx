"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { useI18n } from "@/components/i18n-provider";
import { login } from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const { t } = useI18n();
  const [tenantSlug, setTenantSlug] = useState("demo");
  const [email, setEmail] = useState("demo@example.com");
  const [password, setPassword] = useState("demo12345");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await login({ tenant_slug: tenantSlug, email, password });
      router.push("/dashboard");
    } catch {
      setError(t("login.error"));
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
            <div className="brand-tag">{t("app.tagline")}</div>
          </div>
        </div>

        <h1>{t("login.title")}</h1>
        <p className="subtitle">{t("login.subtitle")}</p>

        <form onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="tenant">{t("login.clinic")}</label>
            <input
              id="tenant"
              value={tenantSlug}
              onChange={(event) => setTenantSlug(event.target.value)}
              placeholder={t("login.clinicPlaceholder")}
              autoComplete="organization"
              required
            />
          </div>

          <div className="field">
            <label htmlFor="email">{t("login.email")}</label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder={t("login.emailPlaceholder")}
              autoComplete="email"
              required
            />
          </div>

          <div className="field">
            <label htmlFor="password">{t("login.password")}</label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="••••••••"
              autoComplete="current-password"
              required
            />
          </div>

          <button className="button" type="submit" disabled={loading}>
            {loading ? t("login.submitting") : t("login.submit")}
          </button>

          {error ? <p className="error">{error}</p> : null}
        </form>

        <p className="muted-small login-links">
          <Link href="/esqueci-senha">{t("login.forgot")}</Link>
          <span>·</span>
          <Link href="/cadastro">{t("login.createAccount")}</Link>
        </p>

        <p className="hint">
          {t("login.demo")} <code>demo</code> · <code>demo@example.com</code> ·{" "}
          <code>demo12345</code>
        </p>
      </section>
    </main>
  );
}

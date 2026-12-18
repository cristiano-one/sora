"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";

import { useI18n } from "@/components/i18n-provider";
import { ApiError, resetPassword } from "@/lib/api";

export default function ResetPasswordPage() {
  const { t } = useI18n();
  const [tenantSlug, setTenantSlug] = useState("");
  const [token, setToken] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setTenantSlug(params.get("tenant") ?? "");
    setToken(params.get("token") ?? "");
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError(t("auth.passwordMismatch"));
      return;
    }
    setLoading(true);
    try {
      await resetPassword({
        tenant_slug: tenantSlug,
        token,
        new_password: password,
      });
      setDone(true);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("recovery.resetError"),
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
            <div className="brand-tag">{t("recovery.resetBrandTag")}</div>
          </div>
        </div>
        <h1>{t("recovery.resetTitle")}</h1>

        {done ? (
          <>
            <p className="public-notice">
              {t("recovery.resetSuccess")}
            </p>
            <Link className="button" href="/login">
              {t("recovery.loginWithNewPassword")}
            </Link>
          </>
        ) : (
          <>
            <p className="subtitle">{t("recovery.resetSubtitle")}</p>
            {error ? <p className="error">{error}</p> : null}
            {!token ? (
              <p className="error">{t("recovery.invalidLink")}</p>
            ) : (
              <form onSubmit={handleSubmit}>
                <div className="field">
                  <label htmlFor="reset-password">
                    {t("recovery.newPassword")}
                  </label>
                  <input
                    id="reset-password"
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    minLength={8}
                    autoComplete="new-password"
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="reset-confirm">
                    {t("auth.confirmPassword")}
                  </label>
                  <input
                    id="reset-confirm"
                    type="password"
                    value={confirmPassword}
                    onChange={(event) =>
                      setConfirmPassword(event.target.value)
                    }
                    minLength={8}
                    autoComplete="new-password"
                    required
                  />
                </div>
                <button className="button" type="submit" disabled={loading}>
                  {loading
                    ? t("recovery.saving")
                    : t("recovery.savePassword")}
                </button>
              </form>
            )}
          </>
        )}

        <p className="muted-small">
          <Link href="/login">{t("auth.backToLogin")}</Link>
        </p>
      </section>
    </main>
  );
}

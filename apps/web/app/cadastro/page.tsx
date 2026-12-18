"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { useI18n } from "@/components/i18n-provider";
import { ApiError, createTenant, login } from "@/lib/api";
import {
  BUSINESS_PROFILES,
  profileOption,
  type BusinessProfile,
} from "@/lib/profiles";

function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
}

export default function SignupPage() {
  const router = useRouter();
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [taxRegime, setTaxRegime] = useState<"MEI" | "COMPLETE">("MEI");
  const [businessProfile, setBusinessProfile] =
    useState<BusinessProfile>("AESTHETICS");
  const [ownerName, setOwnerName] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError(t("auth.passwordMismatch"));
      return;
    }
    setLoading(true);
    try {
      const tenant = await createTenant({
        name: name.trim(),
        slug: slug || slugify(name),
        tax_regime: taxRegime,
        business_profile: businessProfile,
        owner_full_name: ownerName.trim(),
        owner_email: ownerEmail.trim(),
        owner_password: password,
      });
      await login({
        tenant_slug: tenant.slug,
        email: ownerEmail.trim(),
        password,
      });
      router.push("/dashboard");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("signup.createError"),
      );
    } finally {
      setLoading(false);
    }
  }

  const selectedProfile = profileOption(businessProfile);

  return (
    <main className="shell">
      <section className="card">
        <div className="brand">
          <span className="brand-mark">S</span>
          <div>
            <div className="brand-name">Sora Studio</div>
            <div className="brand-tag">{t("signup.brandTag")}</div>
          </div>
        </div>

        <h1>{t("signup.title")}</h1>
        <p className="subtitle">{t("signup.subtitle")}</p>

        {error ? <p className="error">{error}</p> : null}

        <form onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="clinic-name">{t("signup.businessName")}</label>
            <input
              id="clinic-name"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (!slug) setSlug(slugify(event.target.value));
              }}
              required
              maxLength={255}
            />
          </div>
          <div className="field">
            <label htmlFor="clinic-slug">{t("signup.slug")}</label>
            <input
              id="clinic-slug"
              value={slug}
              onChange={(event) => setSlug(slugify(event.target.value))}
              placeholder={t("signup.slugPlaceholder")}
              pattern="^[a-z0-9]+(?:-[a-z0-9]+)*$"
              minLength={3}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="tax-regime">{t("signup.taxRegime")}</label>
            <select
              id="tax-regime"
              value={taxRegime}
              onChange={(event) =>
                setTaxRegime(event.target.value as "MEI" | "COMPLETE")
              }
            >
              <option value="MEI">{t("signup.taxRegimeMei")}</option>
              <option value="COMPLETE">{t("signup.taxRegimeComplete")}</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="business-profile">
              {t("signup.businessProfile")}
            </label>
            <select
              id="business-profile"
              value={businessProfile}
              onChange={(event) =>
                setBusinessProfile(event.target.value as BusinessProfile)
              }
              required
            >
              {BUSINESS_PROFILES.map((profile) => (
                <option key={profile.value} value={profile.value}>
                  {t(
                    `signup.profile.${profile.value}.label`,
                    undefined,
                    profile.label,
                  )}
                </option>
              ))}
            </select>
            <p className="muted-small">
              {t(
                `signup.profile.${selectedProfile.value}.description`,
                undefined,
                selectedProfile.description,
              )}
            </p>
          </div>
          <div className="field">
            <label htmlFor="owner-name">{t("signup.ownerName")}</label>
            <input
              id="owner-name"
              value={ownerName}
              onChange={(event) => setOwnerName(event.target.value)}
              required
              maxLength={255}
            />
          </div>
          <div className="field">
            <label htmlFor="owner-email">{t("signup.ownerEmail")}</label>
            <input
              id="owner-email"
              type="email"
              value={ownerEmail}
              onChange={(event) => setOwnerEmail(event.target.value)}
              autoComplete="email"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="signup-password">{t("auth.password")}</label>
            <input
              id="signup-password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={8}
              autoComplete="new-password"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="signup-confirm">
              {t("auth.confirmPassword")}
            </label>
            <input
              id="signup-confirm"
              type="password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              minLength={8}
              autoComplete="new-password"
              required
            />
          </div>
          <button className="button" type="submit" disabled={loading}>
            {loading ? t("signup.submitting") : t("signup.submit")}
          </button>
        </form>

        <p className="muted-small">
          {t("signup.hasAccount")}{" "}
          <Link href="/login">{t("auth.loginPanel")}</Link>
        </p>
      </section>
    </main>
  );
}

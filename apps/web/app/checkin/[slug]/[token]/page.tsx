"use client";

import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { useI18n } from "@/components/i18n-provider";
import {
  ApiError,
  confirmPublicCheckin,
  getPublicCheckin,
  type PublicCheckin,
} from "@/lib/api";
import { formatTime } from "@/lib/agenda";

export default function CheckinPage() {
  const params = useParams<{ slug: string; token: string }>();
  const slug = Array.isArray(params.slug) ? params.slug[0] : params.slug;
  const token = Array.isArray(params.token) ? params.token[0] : params.token;
  const { t } = useI18n();
  const tRef = useRef(t);
  tRef.current = t;
  const [data, setData] = useState<PublicCheckin | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!slug || !token) {
      setError(tRef.current("checkin.invalidLink"));
      setLoading(false);
      return;
    }
    let active = true;
    getPublicCheckin(slug, token)
      .then((result) => {
        if (active) setData(result);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof ApiError
            ? err.message
            : tRef.current("checkin.loadError"),
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug, token]);

  async function handleCheckin() {
    if (!slug || !token) return;
    setConfirming(true);
    setError(null);
    try {
      setData(await confirmPublicCheckin(slug, token));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("checkin.confirmError"),
      );
    } finally {
      setConfirming(false);
    }
  }

  if (loading) {
    return (
      <main className="public-shell">
        <div className="public-card public-card-narrow">
          <p className="subtitle">{t("checkin.loading")}</p>
        </div>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="public-shell">
        <div className="public-card public-card-narrow">
          <div className="public-success-mark public-success-muted">!</div>
          <h1>{t("checkin.unavailableTitle")}</h1>
          <p className="subtitle">
            {error ?? t("checkin.invalidOrExpired")}
          </p>
        </div>
      </main>
    );
  }

  const checked = data.checked_in_at !== null;
  const blocked = !data.can_checkin && !checked;

  return (
    <main className="public-shell">
      <div className="public-card public-card-narrow checkin-card">
        <div className="brand">
          <div className="brand-mark">S</div>
          <div>
            <div className="brand-name">{data.tenant_name}</div>
            <div className="brand-tag">{t("checkin.brandTag")}</div>
          </div>
        </div>

        <div className={`checkin-mark ${checked ? "checkin-mark-done" : ""}`}>
          {checked ? "✓" : "⌂"}
        </div>
        <h1>
          {checked
            ? t("checkin.greetingDone", { name: data.client_name })
            : t("checkin.greeting", { name: data.client_name })}
        </h1>
        <p className="subtitle">
          {checked
            ? t("checkin.doneSubtitle")
            : blocked
              ? t("checkin.blockedSubtitle")
              : t("checkin.readySubtitle")}
        </p>

        <dl className="public-summary checkin-summary">
          <div>
            <dt>{t("checkin.service")}</dt>
            <dd>{data.service_name}</dd>
          </div>
          <div>
            <dt>{t("checkin.professional")}</dt>
            <dd>{data.collaborator_name}</dd>
          </div>
          <div>
            <dt>{t("checkin.time")}</dt>
            <dd>
              {formatTime(data.starts_at)}–{formatTime(data.ends_at)}
            </dd>
          </div>
        </dl>

        {error ? <p className="error">{error}</p> : null}

        {checked ? (
          <p className="public-notice">
            {t("checkin.doneAt", {
              time: formatTime(data.checked_in_at!),
            })}
          </p>
        ) : data.can_checkin ? (
          <button
            className="button"
            type="button"
            onClick={handleCheckin}
            disabled={confirming}
          >
            {confirming ? t("checkin.confirming") : t("checkin.confirm")}
          </button>
        ) : null}
      </div>
    </main>
  );
}

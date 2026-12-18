"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { AppShell } from "@/components/app-shell";
import { useI18n } from "@/components/i18n-provider";
import {
  ApiError,
  getMe,
  getWaitingRoom,
  type Me,
  type WaitingRoomItem,
} from "@/lib/api";
import {
  formatDateLabel,
  formatTime,
  TENANT_TIME_ZONE,
  todayInTenant,
} from "@/lib/agenda";
import { getActiveLocale } from "@/lib/i18n";
import { WAITING_ROOM_SERVICE_LABEL } from "@/lib/waiting-room";

const REFRESH_INTERVAL_MS = 30_000;

function canViewWaitingRoom(user: Me): boolean {
  return (
    user.role === "OWNER" ||
    user.role === "ADMIN" ||
    user.can_manage_ai_inbox
  );
}

function waitingMinutes(checkedInAt: string, now: number): number {
  const diff = now - new Date(checkedInAt).getTime();
  return Math.max(0, Math.floor(diff / 60_000));
}

export default function WaitingRoomPage() {
  const { t } = useI18n();
  const today = useMemo(() => todayInTenant(), []);
  const [me, setMe] = useState<Me | null>(null);
  const [appointments, setAppointments] = useState<WaitingRoomItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  const load = useCallback(async () => {
    try {
      const user = await getMe();
      setMe(user);
      if (!canViewWaitingRoom(user)) {
        setAppointments([]);
        setError(null);
        setUpdatedAt(new Date());
        return;
      }
      const data = await getWaitingRoom(today);
      setAppointments(data);
      setError(null);
      setUpdatedAt(new Date());
      setNow(Date.now());
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("ops.waitingroom.loadError"),
      );
    } finally {
      setLoading(false);
    }
  }, [t, today]);

  useEffect(() => {
    void load();
    const refresh = window.setInterval(() => {
      void load();
    }, REFRESH_INTERVAL_MS);
    const clock = window.setInterval(() => {
      setNow(Date.now());
    }, 15_000);
    return () => {
      window.clearInterval(refresh);
      window.clearInterval(clock);
    };
  }, [load]);

  const checkedIn = useMemo(
    () =>
      [...appointments].sort(
        (first, second) =>
          new Date(first.checked_in_at).getTime() -
          new Date(second.checked_in_at).getTime(),
      ),
    [appointments],
  );

  const allowed = me !== null && canViewWaitingRoom(me);
  const clockLabel = new Intl.DateTimeFormat(getActiveLocale(), {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: TENANT_TIME_ZONE,
  }).format(new Date(now));

  function toggleFullscreen() {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else if (document.documentElement.requestFullscreen) {
      void document.documentElement.requestFullscreen();
    }
  }

  return (
    <AppShell>
      <div className="waiting-room">
        <header className="page-header waiting-room-header">
          <div>
            <span className="badge">{t("ops.waitingroom.badgeTv")}</span>
            <h1>{t("ops.waitingroom.title")}</h1>
            <p>
              {t("ops.waitingroom.headerSummary", {
                date: formatDateLabel(today),
                count: checkedIn.length,
                time: clockLabel,
              })}
            </p>
          </div>
          <div className="page-actions">
            <button
              className="button button-ghost button-small"
              type="button"
              onClick={() => void load()}
            >
              {t("ops.waitingroom.refreshNow")}
            </button>
            <button
              className="button button-ghost button-small"
              type="button"
              onClick={toggleFullscreen}
            >
              {t("ops.waitingroom.fullscreen")}
            </button>
          </div>
        </header>

        {error ? <p className="error">{error}</p> : null}

        {loading && !me ? (
          <p className="table-empty">{t("ops.waitingroom.loading")}</p>
        ) : !allowed ? (
          <section className="panel">
            <h2>{t("ops.waitingroom.restrictedTitle")}</h2>
            <p>{t("ops.waitingroom.restrictedText")}</p>
          </section>
        ) : checkedIn.length === 0 ? (
          <section className="panel waiting-room-empty">
            <div className="public-success-mark">⌂</div>
            <h2>{t("ops.waitingroom.emptyTitle")}</h2>
            <p>
              {t("ops.waitingroom.emptyText", {
                seconds: REFRESH_INTERVAL_MS / 1000,
              })}
            </p>
          </section>
        ) : (
          <section className="waiting-room-grid">
            {checkedIn.map((appointment) => (
              <article
                className="waiting-room-card"
                key={appointment.id}
              >
                <div className="waiting-room-card-top">
                  <strong>{appointment.client_display_name}</strong>
                  <span className="waiting-room-wait">
                    {t("ops.waitingroom.waitMinutes", {
                      minutes: waitingMinutes(appointment.checked_in_at, now),
                    })}
                  </span>
                </div>
                <div className="waiting-room-service">
                  {t(
                    "ops.waitingroom.service",
                    undefined,
                    WAITING_ROOM_SERVICE_LABEL,
                  )}
                </div>
                <div className="waiting-room-times">
                  <span>
                    {t("ops.waitingroom.scheduledFor", {
                      time: formatTime(appointment.starts_at),
                    })}
                  </span>
                  <span>
                    {t("ops.waitingroom.checkinAt", {
                      time: formatTime(appointment.checked_in_at),
                    })}
                  </span>
                </div>
              </article>
            ))}
          </section>
        )}

        <p className="muted-small waiting-room-foot">
          {t("ops.waitingroom.footer", {
            seconds: REFRESH_INTERVAL_MS / 1000,
          })}
          {updatedAt
            ? ` · ${t("ops.waitingroom.lastUpdated", {
                time: formatTime(updatedAt.toISOString()),
              })}`
            : ""}
        </p>
      </div>
    </AppShell>
  );
}

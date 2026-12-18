"use client";

import { useParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from "react";

import { useI18n } from "@/components/i18n-provider";
import { useTheme } from "@/components/theme-provider";
import { normalizeLocale } from "@/lib/i18n";
import {
  ApiError,
  cancelPublicOwnAppointment,
  confirmMockPublicPayment,
  confirmPublicOwnAppointment,
  createPublicAppointment,
  createPublicSubscription,
  getPublicAppointments,
  getPublicAvailability,
  getPublicBenefits,
  getPublicContext,
  reschedulePublicOwnAppointment,
  type PublicAppointment,
  type PublicBenefits,
  type PublicContext,
  type PublicPayment,
  type PublicPlan,
  type PublicSelfAppointment,
} from "@/lib/api";
import {
  formatDateLabel,
  formatDateOnly,
  formatIsoDate,
  formatTime,
  isoToTenantDate,
  shiftDate,
  toTenantIso,
  todayInTenant,
} from "@/lib/agenda";
import { formatPrice, parseMagicToken } from "@/lib/public";
import { buildThemeVariables } from "@/lib/theme";

const STATUS_KEY: Record<string, string> = {
  SCHEDULED: "public.status.SCHEDULED",
  PENDING_DEPOSIT: "public.status.PENDING_DEPOSIT",
  CONFIRMED: "public.status.CONFIRMED",
  CANCELLED: "public.status.CANCELLED",
  EXPIRED: "public.status.EXPIRED",
  COMPLETED: "public.status.COMPLETED",
  NO_SHOW: "public.status.NO_SHOW",
};

const SELF_ACTIVE_STATUSES = ["SCHEDULED", "PENDING_DEPOSIT", "CONFIRMED"];

// Sentinela de UI para "qualquer profissional". Nunca é enviada como UUID;
// o front converte para `null` nas chamadas da API.
const ANY_PROFESSIONAL = "__any__";

type PendingPayment = {
  payment: PublicPayment;
  kind: "appointment" | "subscription";
  appointment?: PublicAppointment;
  plan?: PublicPlan;
};

export default function PublicBookingPage() {
  const params = useParams<{ slug: string }>();
  const slug = Array.isArray(params.slug) ? params.slug[0] : params.slug;
  const { resolvedTheme } = useTheme();
  const { t, setLocale } = useI18n();
  const tRef = useRef(t);
  const [token, setToken] = useState<string | null>(null);
  const [context, setContext] = useState<PublicContext | null>(null);
  const [appointments, setAppointments] = useState<PublicSelfAppointment[]>([]);
  const [benefits, setBenefits] = useState<PublicBenefits | null>(null);
  const [appointmentActionId, setAppointmentActionId] = useState<string | null>(
    null,
  );
  const [appointmentError, setAppointmentError] = useState<string | null>(null);
  const [appointmentNotice, setAppointmentNotice] = useState<string | null>(
    null,
  );
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState(todayInTenant());
  const [rescheduleSlots, setRescheduleSlots] = useState<string[]>([]);
  const [rescheduleSlot, setRescheduleSlot] = useState("");
  const [rescheduleLoading, setRescheduleLoading] = useState(false);
  const [date, setDate] = useState(todayInTenant());
  const [serviceId, setServiceId] = useState("");
  const [professionalId, setProfessionalId] = useState("");
  const [slots, setSlots] = useState<string[]>([]);
  const [selectedSlot, setSelectedSlot] = useState("");
  const [fullName, setFullName] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [subscribingPlanId, setSubscribingPlanId] = useState<string | null>(
    null,
  );
  const [linkInvalid, setLinkInvalid] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<PublicAppointment | null>(
    null,
  );
  const [pendingPayment, setPendingPayment] = useState<PendingPayment | null>(
    null,
  );
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [copyLabel, setCopyLabel] = useState(() => t("public.copyPix"));

  useEffect(() => {
    tRef.current = t;
  }, [t]);

  useEffect(() => {
    if (!slug) {
      setLinkInvalid(true);
      setLoading(false);
      return;
    }
    const magic = parseMagicToken(window.location.search);
    if (!magic) {
      setLinkInvalid(true);
      setLoading(false);
      return;
    }

    let active = true;
    setToken(magic);
    Promise.all([
      getPublicContext(slug, magic),
      getPublicAppointments(slug, magic),
      getPublicBenefits(slug, magic),
    ])
      .then(([data, appointmentData, benefitsData]) => {
        if (!active) return;
        setContext(data);
        setLocale(normalizeLocale(data.locale));
        setAppointments(appointmentData);
        setBenefits(benefitsData);
        setFullName(data.client_name ?? "");
        if (data.services.length > 0) {
          setServiceId(data.services[0].id);
        }
        if (data.professionals.length > 1) {
          setProfessionalId(ANY_PROFESSIONAL);
        } else if (data.professionals.length === 1) {
          setProfessionalId(data.professionals[0].id);
        }
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          setLinkInvalid(true);
        } else {
          setError(tRef.current("public.contextLoadError"));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [setLocale, slug]);

  const refreshSlots = useCallback(async () => {
    if (!slug || !token || !serviceId || !professionalId || !date) {
      setSlots([]);
      return;
    }
    setLoadingSlots(true);
    setSlotsError(null);
    try {
      const data = await getPublicAvailability(
        slug,
        token,
        serviceId,
        professionalId === ANY_PROFESSIONAL ? null : professionalId,
        date,
      );
      setSlots(data.available_slots);
      setSelectedSlot((current) =>
        data.available_slots.includes(current) ? current : "",
      );
    } catch (err) {
      setSlots([]);
      setSelectedSlot("");
      if (err instanceof ApiError && err.status === 401) {
        setLinkInvalid(true);
      } else {
        setSlotsError(tRef.current("public.slotsLoadError"));
      }
    } finally {
      setLoadingSlots(false);
    }
  }, [slug, token, serviceId, professionalId, date]);

  useEffect(() => {
    void refreshSlots();
  }, [refreshSlots]);

  const reloadContext = useCallback(async () => {
    if (!slug || !token) return null;
    const data = await getPublicContext(slug, token);
    setContext(data);
    return data;
  }, [slug, token]);

  const reloadSelfService = useCallback(async () => {
    if (!slug || !token) return;
    const [appointmentData, benefitsData] = await Promise.all([
      getPublicAppointments(slug, token),
      getPublicBenefits(slug, token),
    ]);
    setAppointments(appointmentData);
    setBenefits(benefitsData);
  }, [slug, token]);

  const rescheduleAppointment = useMemo(
    () => appointments.find((item) => item.id === rescheduleId) ?? null,
    [appointments, rescheduleId],
  );

  const service = useMemo(
    () => context?.services.find((item) => item.id === serviceId) ?? null,
    [context, serviceId],
  );
  const professional = useMemo(
    () =>
      professionalId === ANY_PROFESSIONAL
        ? null
        : context?.professionals.find((item) => item.id === professionalId) ??
          null,
    [context, professionalId],
  );
  const onlyService =
    context?.services.length === 1 ? context.services[0] : null;
  const onlyServicePrice = onlyService ? formatPrice(onlyService.price) : null;
  const onlyProfessional =
    context?.professionals.length === 1 ? context.professionals[0] : null;
  const hasOptions =
    Boolean(context) &&
    (context?.services.length ?? 0) > 0 &&
    (context?.professionals.length ?? 0) > 0;
  const themeStyle = context
    ? (buildThemeVariables(
        context.theme_primary_color,
        resolvedTheme,
      ) as CSSProperties)
    : undefined;
  const activeSubscription = benefits
    ? benefits.subscription
    : (context?.subscription ?? null);

  function statusLabel(status: string): string {
    const key = STATUS_KEY[status];
    return key ? t(key) : status;
  }

  function cycleLabel(cycle: "MONTHLY" | "QUARTERLY"): string {
    return t(
      cycle === "MONTHLY"
        ? "public.billingMonthly"
        : "public.billingQuarterly",
    );
  }

  function openPayment(next: PendingPayment) {
    setPendingPayment(next);
    setConfirmation(null);
    setError(null);
    setCopyLabel(t("public.copyPix"));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (
      !slug ||
      !token ||
      !serviceId ||
      !professionalId ||
      !selectedSlot ||
      !fullName.trim()
    ) {
      setError(t("public.fillRequired"));
      return;
    }

    setSubmitting(true);
    try {
      const appointment = await createPublicAppointment(slug, {
        token,
        service_id: serviceId,
        collaborator_id:
          professionalId === ANY_PROFESSIONAL ? null : professionalId,
        starts_at: toTenantIso(date, selectedSlot),
        full_name: fullName.trim(),
      });
      if (appointment.payment) {
        openPayment({
          payment: appointment.payment,
          kind: "appointment",
          appointment,
        });
      } else {
        setConfirmation(appointment);
        void refreshSelfServiceData();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          setLinkInvalid(true);
        } else if (err.status === 409 || err.status === 422) {
          setError(err.message);
        } else {
          setError(t("public.bookingError"));
        }
      } else {
        setError(t("public.bookingError"));
      }
      await refreshSlots();
    } finally {
      setSubmitting(false);
    }
  }

  async function refreshSelfServiceData() {
    await reloadSelfService();
    try {
      await reloadContext();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setLinkInvalid(true);
      }
    }
  }

  async function loadRescheduleSlots(
    appointment: PublicSelfAppointment,
    day: string,
  ) {
    if (!slug || !token || !day) {
      setRescheduleSlots([]);
      return;
    }
    setRescheduleLoading(true);
    setAppointmentError(null);
    try {
      const data = await getPublicAvailability(
        slug,
        token,
        appointment.service_id,
        appointment.collaborator_id,
        day,
      );
      setRescheduleSlots(data.available_slots);
      setRescheduleSlot("");
    } catch (err) {
      setRescheduleSlots([]);
      setRescheduleSlot("");
      if (err instanceof ApiError && err.status === 401) {
        setLinkInvalid(true);
      } else {
        setAppointmentError(t("public.slotsLoadError"));
      }
    } finally {
      setRescheduleLoading(false);
    }
  }

  async function openReschedule(appointment: PublicSelfAppointment) {
    const day = isoToTenantDate(appointment.starts_at);
    setRescheduleId(appointment.id);
    setRescheduleDate(day);
    setRescheduleSlot("");
    setAppointmentError(null);
    setAppointmentNotice(null);
    await loadRescheduleSlots(appointment, day);
  }

  async function handleConfirmOwnAppointment(
    appointment: PublicSelfAppointment,
  ) {
    if (!slug || !token) return;
    setAppointmentActionId(appointment.id);
    setAppointmentError(null);
    setAppointmentNotice(null);
    try {
      await confirmPublicOwnAppointment(slug, token, appointment.id);
      await refreshSelfServiceData();
      setAppointmentNotice(t("public.confirmSuccess"));
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) setLinkInvalid(true);
        else if (err.status === 409 || err.status === 422) {
          setAppointmentError(err.message);
        } else {
          setAppointmentError(t("public.confirmError"));
        }
      } else {
        setAppointmentError(t("public.confirmError"));
      }
    } finally {
      setAppointmentActionId(null);
    }
  }

  async function handleCancelOwnAppointment(
    appointment: PublicSelfAppointment,
  ) {
    if (!slug || !token) return;
    if (
      !window.confirm(
        t("public.cancelConfirm", { service: appointment.service_name }),
      )
    ) {
      return;
    }
    setAppointmentActionId(appointment.id);
    setAppointmentError(null);
    setAppointmentNotice(null);
    try {
      await cancelPublicOwnAppointment(slug, token, appointment.id);
      setRescheduleId(null);
      await refreshSelfServiceData();
      setAppointmentNotice(t("public.cancelSuccess"));
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) setLinkInvalid(true);
        else if (err.status === 409 || err.status === 422) {
          setAppointmentError(err.message);
        } else {
          setAppointmentError(t("public.cancelError"));
        }
      } else {
        setAppointmentError(t("public.cancelError"));
      }
    } finally {
      setAppointmentActionId(null);
    }
  }

  async function handleRescheduleOwnAppointment(
    event: FormEvent<HTMLFormElement>,
    appointment: PublicSelfAppointment,
  ) {
    event.preventDefault();
    if (!slug || !token) return;
    if (!rescheduleSlot) {
      setAppointmentError(t("public.chooseNewSlot"));
      return;
    }
    setAppointmentActionId(appointment.id);
    setAppointmentError(null);
    setAppointmentNotice(null);
    try {
      await reschedulePublicOwnAppointment(
        slug,
        token,
        appointment.id,
        toTenantIso(rescheduleDate, rescheduleSlot),
      );
      setRescheduleId(null);
      setRescheduleSlot("");
      setRescheduleSlots([]);
      await refreshSelfServiceData();
      setAppointmentNotice(t("public.rescheduleSuccess"));
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) setLinkInvalid(true);
        else if (err.status === 409 || err.status === 422) {
          setAppointmentError(err.message);
        } else {
          setAppointmentError(t("public.rescheduleError"));
        }
      } else {
        setAppointmentError(t("public.rescheduleError"));
      }
    } finally {
      setAppointmentActionId(null);
    }
  }

  async function handleSubscribe(plan: PublicPlan) {
    setError(null);
    setNotice(null);
    if (!slug || !token) return;
    if (!fullName.trim()) {
      setError(t("public.nameBeforePlan"));
      return;
    }

    setSubscribingPlanId(plan.id);
    try {
      const subscription = await createPublicSubscription(slug, {
        token,
        plan_id: plan.id,
        full_name: fullName.trim(),
      });
      if (subscription.payment) {
        openPayment({
          payment: subscription.payment,
          kind: "subscription",
          plan,
        });
      } else {
        await refreshSelfServiceData();
        setNotice(t("public.planActivated", { plan: plan.name }));
      }
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          setLinkInvalid(true);
        } else if (err.status === 409 || err.status === 422) {
          setError(err.message);
        } else {
          setError(t("public.planError"));
        }
      } else {
        setError(t("public.planError"));
      }
    } finally {
      setSubscribingPlanId(null);
    }
  }

  async function handlePaymentConfirm() {
    if (!pendingPayment || !slug || !token) return;
    setPaymentBusy(true);
    setError(null);
    try {
      const result = await confirmMockPublicPayment(
        slug,
        token,
        pendingPayment.payment.id,
      );
      if (pendingPayment.kind === "appointment" && pendingPayment.appointment) {
        setConfirmation({
          ...pendingPayment.appointment,
          status: result.appointment_status ?? pendingPayment.appointment.status,
          payment: result,
        });
        setPendingPayment(null);
        void refreshSelfServiceData();
      } else {
        await refreshSelfServiceData();
        const planName = pendingPayment.plan?.name;
        setPendingPayment(null);
        setNotice(
          planName
            ? t("public.planActivated", { plan: planName })
            : t("public.planActivatedGeneric"),
        );
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          setLinkInvalid(true);
        } else if (
          err.status === 409 &&
          err.message.toLowerCase().includes("expirado")
        ) {
          setPendingPayment(null);
          setError(t("public.paymentExpired"));
        } else {
          setError(err.message);
        }
      } else {
        setError(t("public.pixConfirmError"));
      }
      await refreshSelfServiceData();
      await refreshSlots();
    } finally {
      setPaymentBusy(false);
    }
  }

  async function handleCopyPix() {
    if (!pendingPayment) return;
    try {
      await navigator.clipboard.writeText(
        pendingPayment.payment.pix_copy_paste,
      );
      setCopyLabel(t("public.pixCopied"));
    } catch {
      setCopyLabel(t("public.copyPix"));
    }
  }

  function closePayment() {
    if (pendingPayment?.kind === "appointment" && pendingPayment.appointment) {
      setConfirmation(pendingPayment.appointment);
    }
    setPendingPayment(null);
    setError(null);
  }

  function resetBooking() {
    setConfirmation(null);
    setSelectedSlot("");
    setError(null);
    setNotice(null);
    void refreshSlots();
  }

  if (linkInvalid) {
    return (
      <main className="public-shell">
        <div className="public-card public-card-narrow">
          <div className="brand">
            <div className="brand-mark">S</div>
            <div>
              <div className="brand-name">Sora Studio</div>
              <div className="brand-tag">{t("public.brandTag")}</div>
            </div>
          </div>
          <h1>{t("public.invalidTitle")}</h1>
          <p className="subtitle">{t("public.invalidMessage")}</p>
        </div>
      </main>
    );
  }

  if (loading) {
    return (
      <main className="public-shell">
        <div className="public-card public-card-narrow">
          <p className="subtitle">{t("public.loading")}</p>
        </div>
      </main>
    );
  }

  if (!context) {
    return (
      <main className="public-shell">
        <div className="public-card public-card-narrow">
          <div className="brand">
            <div className="brand-mark">S</div>
            <div>
              <div className="brand-name">Sora Studio</div>
              <div className="brand-tag">{t("public.brandTag")}</div>
            </div>
          </div>
          <h1>{t("public.loadErrorTitle")}</h1>
          <p className="subtitle">
            {error ?? t("public.loadErrorFallback")}
          </p>
        </div>
      </main>
    );
  }

  if (pendingPayment) {
    const amount = formatPrice(pendingPayment.payment.amount);
    return (
      <main className="public-shell" style={themeStyle}>
        <div className="public-card">
          <div className="brand">
            <div className="brand-mark">S</div>
            <div>
              <div className="brand-name">{context.tenant_name}</div>
              <div className="brand-tag">{t("public.paymentTag")}</div>
            </div>
          </div>

          <h1>
            {pendingPayment.kind === "appointment"
              ? t("public.payDepositTitle")
              : t("public.activatePlanTitle")}
          </h1>
          <p className="subtitle">
            {pendingPayment.kind === "appointment"
              ? t("public.payDepositSubtitle")
              : t("public.activatePlanSubtitle")}
          </p>

          {pendingPayment.plan ? (
            <div className="public-resume">
              <strong>{pendingPayment.plan.name}</strong>
              <span>
                {formatPrice(pendingPayment.plan.price)} ·{" "}
                {cycleLabel(pendingPayment.plan.billing_cycle)}
              </span>
            </div>
          ) : null}

          {pendingPayment.appointment ? (
            <div className="public-resume">
              <strong>{pendingPayment.appointment.service_name}</strong>
              <span>
                {formatDateLabel(date)} ·{" "}
                {formatTime(pendingPayment.appointment.starts_at)}–
                {formatTime(pendingPayment.appointment.ends_at)}
              </span>
            </div>
          ) : null}

          <div className="public-payment-amount">{amount}</div>

          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className="public-qr"
            src={pendingPayment.payment.qr_code_data_uri}
            alt={t("public.pixQrAlt")}
          />

          <div className="public-pix-box">
            <code>{pendingPayment.payment.pix_copy_paste}</code>
            <button
              className="button button-ghost button-small"
              type="button"
              onClick={handleCopyPix}
            >
              {copyLabel}
            </button>
          </div>

          <p className="public-note">
            {t("public.pixExpires", {
              time: formatTime(pendingPayment.payment.expires_at),
            })}
          </p>

          <button
            className="button"
            type="button"
            onClick={handlePaymentConfirm}
            disabled={paymentBusy}
          >
            {paymentBusy ? t("public.confirming") : t("public.simulatePix")}
          </button>
          <button
            className="button button-ghost"
            type="button"
            onClick={closePayment}
            disabled={paymentBusy}
          >
            {t("public.back")}
          </button>

          {error ? <p className="error">{error}</p> : null}

          <p className="public-note">{t("public.demoNote")}</p>
        </div>
      </main>
    );
  }

  if (confirmation) {
    const confirmedDeposit = formatPrice(confirmation.deposit_amount);
    return (
      <main className="public-shell" style={themeStyle}>
        <div className="public-card">
          <div className="brand">
            <div className="brand-mark">S</div>
            <div>
              <div className="brand-name">Sora Studio</div>
              <div className="brand-tag">{context.tenant_name}</div>
            </div>
          </div>

          <div className="public-success-mark">✓</div>
          <h1>{t("public.reservedTitle")}</h1>
          <p className="subtitle">
            {confirmation.status === "PENDING_DEPOSIT"
              ? t("public.reservedDeposit")
              : t("public.reservedSuccess")}
          </p>

          <dl className="public-summary">
            <div>
              <dt>{t("public.service")}</dt>
              <dd>{confirmation.service_name}</dd>
            </div>
            <div>
              <dt>{t("public.professional")}</dt>
              <dd>{confirmation.collaborator_name}</dd>
            </div>
            <div>
              <dt>{t("public.date")}</dt>
              <dd>{formatDateLabel(date)}</dd>
            </div>
            <div>
              <dt>{t("public.time")}</dt>
              <dd>
                {formatTime(confirmation.starts_at)}–
                {formatTime(confirmation.ends_at)}
              </dd>
            </div>
            <div>
              <dt>{t("public.status")}</dt>
              <dd>{statusLabel(confirmation.status)}</dd>
            </div>
            {confirmedDeposit ? (
              <div>
                <dt>{t("public.deposit")}</dt>
                <dd>{confirmedDeposit}</dd>
              </div>
            ) : null}
          </dl>

          {confirmation.used_subscription ? (
            <p className="public-note">{t("public.quotaUsed")}</p>
          ) : null}

          {confirmation.status === "PENDING_DEPOSIT" ? (
            <>
              <p className="public-note">{t("public.depositNote")}</p>
              {confirmation.payment ? (
                <button
                  className="button"
                  type="button"
                  onClick={() =>
                    openPayment({
                      payment: confirmation.payment as PublicPayment,
                      kind: "appointment",
                      appointment: confirmation,
                    })
                  }
                >
                  {t("public.payDeposit")}
                </button>
              ) : null}
            </>
          ) : (
            <p className="public-note">{t("public.keepInfo")}</p>
          )}

          <button className="button button-ghost" type="button" onClick={resetBooking}>
            {t("public.newBooking")}
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="public-shell" style={themeStyle}>
      <div className="public-card">
        <div className="brand">
          <div className="brand-mark">S</div>
          <div>
            <div className="brand-name">{context.tenant_name}</div>
            <div className="brand-tag">{t("public.brandTag")}</div>
          </div>
        </div>

        <h1>
          {context.client_name
            ? t("public.greeting", {
                name: context.client_name.split(" ")[0],
              })
            : t("public.heroTitle")}
        </h1>
        <p className="subtitle">{t("public.bookingSubtitle")}</p>

        {notice ? <p className="public-notice">{notice}</p> : null}

        {context.client_name || appointments.length > 0 ? (
          <section className="public-step public-self-service">
            <h2>{t("public.myAppointments")}</h2>
            {appointmentError ? (
              <p className="error">{appointmentError}</p>
            ) : null}
            {appointmentNotice ? (
              <p className="public-notice">{appointmentNotice}</p>
            ) : null}
            {appointments.length === 0 ? (
              <p className="public-empty">{t("public.noSelfAppointments")}</p>
            ) : (
              <div className="public-appointments">
                {appointments.map((appointment) => {
                  const busy = appointmentActionId === appointment.id;
                  const active = SELF_ACTIVE_STATUSES.includes(
                    appointment.status,
                  );
                  const isPast =
                    new Date(appointment.starts_at).getTime() <= Date.now();
                  const canConfirm =
                    appointment.status === "SCHEDULED" && !isPast;
                  const canReschedule =
                    (appointment.status === "SCHEDULED" ||
                      appointment.status === "CONFIRMED") &&
                    !isPast;
                  const canCancel = active && !isPast;
                  const canCheckin =
                    Boolean(appointment.checkin_url) &&
                    appointment.status !== "PENDING_DEPOSIT";
                  return (
                    <article
                      className="public-appointment"
                      key={appointment.id}
                    >
                      <div className="public-appointment-head">
                        <div>
                          <strong>{appointment.service_name}</strong>
                          <span>{appointment.collaborator_name}</span>
                        </div>
                        <span
                          className={`status status-${appointment.status.toLowerCase()}`}
                        >
                          {statusLabel(appointment.status)}
                        </span>
                      </div>
                      <div className="public-appointment-meta">
                        <span>
                          {formatIsoDate(appointment.starts_at)} ·{" "}
                          {formatTime(appointment.starts_at)}–
                          {formatTime(appointment.ends_at)}
                        </span>
                        {appointment.used_subscription ? (
                          <span>{t("public.planQuotaUsed")}</span>
                        ) : null}
                        {appointment.checked_in_at ? (
                          <span>
                            {t("public.checkedInAt", {
                              time: formatTime(appointment.checked_in_at),
                            })}
                          </span>
                        ) : null}
                        {appointment.deposit_amount &&
                        appointment.status === "PENDING_DEPOSIT" ? (
                          <span>
                            {t("public.pendingDeposit", {
                              amount:
                                formatPrice(appointment.deposit_amount) ?? "",
                            })}
                          </span>
                        ) : null}
                      </div>

                      <div className="public-appointment-actions">
                        {canConfirm ? (
                          <button
                            className="button button-small"
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              handleConfirmOwnAppointment(appointment)
                            }
                          >
                            {busy ? t("public.confirming") : t("public.confirm")}
                          </button>
                        ) : null}
                        {canReschedule ? (
                          <button
                            className="button button-ghost button-small"
                            type="button"
                            disabled={busy}
                            onClick={() => openReschedule(appointment)}
                          >
                            {t("public.reschedule")}
                          </button>
                        ) : null}
                        {canCancel ? (
                          <button
                            className="button button-ghost button-small button-danger"
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              handleCancelOwnAppointment(appointment)
                            }
                          >
                            {t("public.cancel")}
                          </button>
                        ) : null}
                        {canCheckin && appointment.checkin_url ? (
                          <a
                            className="button button-ghost button-small"
                            href={appointment.checkin_url}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {t("public.checkIn")}
                          </a>
                        ) : null}
                      </div>

                      {rescheduleId === appointment.id ? (
                        <form
                          className="public-reschedule-form"
                          onSubmit={(event) =>
                            handleRescheduleOwnAppointment(event, appointment)
                          }
                        >
                          <label>
                            {t("public.newDate")}
                            <input
                              aria-label={t("public.newDateAria")}
                              type="date"
                              value={rescheduleDate}
                              min={todayInTenant()}
                              onChange={(event) => {
                                const nextDate = event.target.value;
                                if (!nextDate) return;
                                setRescheduleDate(nextDate);
                                void loadRescheduleSlots(
                                  appointment,
                                  nextDate,
                                );
                              }}
                              required
                            />
                          </label>
                          {rescheduleLoading ? (
                            <p className="public-empty">
                              {t("public.loadingSlots")}
                            </p>
                          ) : rescheduleSlots.length === 0 ? (
                            <p className="public-empty">
                              {t("public.noRescheduleSlots")}
                            </p>
                          ) : (
                            <div className="slot-grid">
                              {rescheduleSlots.map((slot) => (
                                <button
                                  key={slot}
                                  className={`slot ${
                                    rescheduleSlot === slot ? "active" : ""
                                  }`}
                                  type="button"
                                  onClick={() => setRescheduleSlot(slot)}
                                >
                                  {slot}
                                </button>
                              ))}
                            </div>
                          )}
                          <div className="public-appointment-actions">
                            <button
                              className="button button-small"
                              type="submit"
                              disabled={busy || !rescheduleSlot}
                            >
                              {busy
                                ? t("public.rescheduling")
                                : t("public.confirmReschedule")}
                            </button>
                            <button
                              className="button button-ghost button-small"
                              type="button"
                              onClick={() => setRescheduleId(null)}
                            >
                              {t("public.back")}
                            </button>
                          </div>
                        </form>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        ) : null}

        {!hasOptions ? (
          <p className="public-empty">{t("public.noOnlineSlots")}</p>
        ) : (
          <form onSubmit={handleSubmit}>
            <section className="public-step">
              <h2>{t("public.stepService")}</h2>
              {onlyService ? (
                <div className="public-option public-option-single active">
                  <strong>{onlyService.name}</strong>
                  <span>
                    {onlyService.duration_minutes} min
                    {onlyServicePrice ? ` · ${onlyServicePrice}` : ""}
                    <em className="public-option-badge">
                      {t("public.onlyAvailable")}
                    </em>
                  </span>
                </div>
              ) : (
                <div className="public-options">
                  {context.services.map((item) => {
                    const price = formatPrice(item.price);
                    return (
                      <button
                        key={item.id}
                        className={`public-option ${
                          serviceId === item.id ? "active" : ""
                        }`}
                        type="button"
                        onClick={() => {
                          setServiceId(item.id);
                          setSelectedSlot("");
                        }}
                      >
                        <strong>{item.name}</strong>
                        <span>
                          {item.duration_minutes} min
                          {price ? ` · ${price}` : ""}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="public-step">
              <h2>{t("public.stepProfessional")}</h2>
              {context.professionals.length > 1 ? (
                <>
                  <div className="public-options public-options-row">
                    <button
                      className={`public-option ${
                        professionalId === ANY_PROFESSIONAL ? "active" : ""
                      }`}
                      type="button"
                      onClick={() => {
                        setProfessionalId(ANY_PROFESSIONAL);
                        setSelectedSlot("");
                      }}
                    >
                      <strong>{t("public.anyProfessional")}</strong>
                      <span>{t("public.anyProfessionalHint")}</span>
                    </button>
                    {context.professionals.map((item) => (
                      <button
                        key={item.id}
                        className={`public-option ${
                          professionalId === item.id ? "active" : ""
                        }`}
                        type="button"
                        onClick={() => {
                          setProfessionalId(item.id);
                          setSelectedSlot("");
                        }}
                      >
                        <strong>{item.full_name}</strong>
                      </button>
                    ))}
                  </div>
                  {professionalId === ANY_PROFESSIONAL ? (
                    <p className="public-note">
                      {t("public.anyProfessionalNote")}
                    </p>
                  ) : null}
                </>
              ) : onlyProfessional ? (
                <div className="public-option public-option-single active">
                  <strong>{onlyProfessional.full_name}</strong>
                  <span>{t("public.onlyAvailable")}</span>
                </div>
              ) : null}
            </section>

            <section className="public-step">
              <h2>{t("public.stepDateTime")}</h2>
              <div className="public-datebar">
                <button
                  className="button button-ghost button-small"
                  type="button"
                  onClick={() => setDate(shiftDate(date, -1))}
                  disabled={!date || date <= todayInTenant()}
                >
                  ←
                </button>
                <input
                  aria-label={t("public.date")}
                  type="date"
                  value={date}
                  min={todayInTenant()}
                  onChange={(event) => {
                    if (!event.target.value) return;
                    setDate(event.target.value);
                    setSelectedSlot("");
                  }}
                />
                <button
                  className="button button-ghost button-small"
                  type="button"
                  onClick={() => setDate(shiftDate(date, 1))}
                  disabled={!date}
                >
                  →
                </button>
              </div>
              <p className="public-date-label">
                {date ? formatDateLabel(date) : t("public.chooseDate")}
              </p>

              {slotsError ? (
                <p className="error">{slotsError}</p>
              ) : loadingSlots ? (
                <p className="public-empty">{t("public.loadingSlots")}</p>
              ) : slots.length === 0 ? (
                <p className="public-empty">{t("public.noSlots")}</p>
              ) : (
                <div className="slot-grid">
                  {slots.map((slot) => (
                    <button
                      key={slot}
                      className={`slot ${selectedSlot === slot ? "active" : ""}`}
                      type="button"
                      onClick={() => setSelectedSlot(slot)}
                    >
                      {slot}
                    </button>
                  ))}
                </div>
              )}
            </section>

            <section className="public-step">
              <h2>{t("public.stepDetails")}</h2>
              <div className="field">
                <label htmlFor="full-name">{t("public.fullName")}</label>
                <input
                  id="full-name"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  placeholder={t("public.fullNamePlaceholder")}
                  maxLength={255}
                  required
                />
              </div>
            </section>

            {context.plans.length > 0 ||
            activeSubscription ||
            (benefits?.credits.length ?? 0) > 0 ? (
              <section className="public-step">
                <h2>{t("public.stepPlans")}</h2>
                {activeSubscription ? (
                  <div className="public-subscription">
                    <div className="public-subscription-head">
                      <strong>{activeSubscription.plan_name}</strong>
                      <span>
                        {t("public.activeUntil", {
                          date: formatIsoDate(
                            activeSubscription.current_period_end,
                          ),
                        })}
                      </span>
                    </div>
                    <div className="public-quota-list">
                      {activeSubscription.quotas.map((quota) => (
                        <div key={quota.service_id}>
                          <span>{quota.service_name}</span>
                          <strong>
                            {t("public.quotaRemaining", {
                              remaining: quota.remaining,
                              total: quota.uses_per_cycle,
                            })}
                          </strong>
                        </div>
                      ))}
                    </div>
                    <p className="public-note">{t("public.quotaNote")}</p>
                  </div>
                ) : context.plans.length > 0 ? (
                  <div className="public-plans">
                    {context.plans.map((plan) => (
                      <article className="public-plan" key={plan.id}>
                        <div className="public-plan-info">
                          <strong>{plan.name}</strong>
                          {plan.description ? (
                            <span>{plan.description}</span>
                          ) : null}
                          <div className="public-plan-price">
                            {formatPrice(plan.price)}{" "}
                            <small>{cycleLabel(plan.billing_cycle)}</small>
                          </div>
                          <ul>
                            {plan.items.map((item) => (
                              <li key={item.service_id}>
                                {item.service_name} ·{" "}
                                {t("public.planUsesPerCycle", {
                                  count: item.uses_per_cycle,
                                })}
                              </li>
                            ))}
                          </ul>
                        </div>
                        <button
                          className="button button-ghost button-small"
                          type="button"
                          onClick={() => handleSubscribe(plan)}
                          disabled={subscribingPlanId !== null}
                        >
                          {subscribingPlanId === plan.id
                            ? t("public.subscribing")
                            : t("public.subscribe")}
                        </button>
                      </article>
                    ))}
                  </div>
                ) : null}

                {benefits && benefits.credits.length > 0 ? (
                  <div className="public-credits">
                    <strong>{t("public.activeCredits")}</strong>
                    {benefits.credits.map((credit) => (
                      <div
                        className="public-credit-row"
                        key={`${credit.reference}-${credit.expires_at}`}
                      >
                        <span>
                          {credit.reason === "BIRTHDAY"
                            ? t("public.birthdayCredit")
                            : credit.reason}{" "}
                          ·{" "}
                          {t("public.validUntil", {
                            date: formatDateOnly(credit.expires_at),
                          })}
                        </span>
                        <strong>
                          {formatPrice(credit.remaining_amount)}
                        </strong>
                      </div>
                    ))}
                  </div>
                ) : null}
              </section>
            ) : null}

            {service ? (
              <div className="public-resume">
                <strong>{service.name}</strong>
                <span>
                  {professional
                    ? professional.full_name
                    : t("public.anyProfessional")}{" "}
                  · {formatDateLabel(date)}
                  {selectedSlot ? ` · ${selectedSlot}` : ""}
                </span>
              </div>
            ) : null}

            <button className="button" type="submit" disabled={submitting}>
              {submitting
                ? t("public.reserving")
                : t("public.confirmBooking")}
            </button>

            {error ? <p className="error">{error}</p> : null}

            <p className="public-note">{t("public.consentNote")}</p>
          </form>
        )}
      </div>
    </main>
  );
}

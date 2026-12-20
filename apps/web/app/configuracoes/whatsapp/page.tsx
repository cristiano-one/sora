"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { useI18n } from "@/components/i18n-provider";
import { InfoHint } from "@/components/info-hint";
import { useSettings } from "@/components/settings/settings-context";
import {
  ApiError,
  connectWhatsApp,
  connectWhatsAppTestNumber,
  disconnectWhatsApp,
  getWhatsAppConnection,
  type WhatsAppConnection,
} from "@/lib/api";
import { getActiveLocale } from "@/lib/i18n";
import {
  isEmbeddedSignupCompletionEvent,
  isFacebookOrigin,
  parseEmbeddedSignupMessage,
} from "@/lib/whatsapp-signup";

type FacebookLoginResponse = {
  authResponse?: { code?: string } | null;
  status: string;
};

type FacebookSdk = {
  init(options: {
    appId: string;
    autoLogAppEvents: boolean;
    xfbml: boolean;
    version: string;
  }): void;
  login(
    callback: (response: FacebookLoginResponse) => void,
    options: Record<string, unknown>,
  ): void;
};

type Translator = (
  key: string,
  vars?: Record<string, string | number>,
  fallback?: string,
) => string;

declare global {
  interface Window {
    FB?: FacebookSdk;
    fbAsyncInit?: () => void;
  }
}

function loadFacebookSdk(
  appId: string,
  version: string,
  t: Translator,
): Promise<FacebookSdk> {
  if (window.FB) {
    window.FB.init({
      appId,
      autoLogAppEvents: true,
      xfbml: true,
      version,
    });
    return Promise.resolve(window.FB);
  }
  return new Promise((resolve, reject) => {
    window.fbAsyncInit = () => {
      const sdk = window.FB;
      if (!sdk) {
        reject(new Error(t("whatsapp.sdkUnavailable")));
        return;
      }
      sdk.init({
        appId,
        autoLogAppEvents: true,
        xfbml: true,
        version,
      });
      resolve(sdk);
    };
    document.getElementById("facebook-jssdk")?.remove();
    const script = document.createElement("script");
    script.id = "facebook-jssdk";
    script.src = "https://connect.facebook.net/en_US/sdk.js";
    script.async = true;
    script.defer = true;
    script.crossOrigin = "anonymous";
    script.onerror = () =>
      reject(new Error(t("whatsapp.sdkLoadError")));
    document.body.appendChild(script);
  });
}

function formatDateTime(value: string | null): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat(getActiveLocale(), {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
}

const REGISTRATION_KEY: Record<string, string> = {
  REGISTERED: "whatsapp.registration.REGISTERED",
  FAILED: "whatsapp.registration.FAILED",
  PENDING: "whatsapp.registration.PENDING",
  SKIPPED: "whatsapp.registration.SKIPPED",
};

export default function WhatsAppSettingsPage() {
  const { me } = useSettings();
  const { t } = useI18n();
  const tRef = useRef(t);
  const [connection, setConnection] = useState<WhatsAppConnection | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [code, setCode] = useState<string | null>(null);
  const [signup, setSignup] = useState<{
    wabaId: string;
    phoneNumberId: string;
  } | null>(null);
  const submitted = useRef(false);
  const [testPhoneId, setTestPhoneId] = useState("");
  const [testWabaId, setTestWabaId] = useState("");
  const [testToken, setTestToken] = useState("");
  const [testBusy, setTestBusy] = useState(false);

  const isOwner = me?.role === "OWNER";

  useEffect(() => {
    tRef.current = t;
  }, [t]);

  const loadConnection = useCallback(async () => {
    setLoading(true);
    try {
      setConnection(await getWhatsAppConnection());
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : tRef.current("whatsapp.loadError"),
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadConnection();
  }, [loadConnection]);

  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      if (!isFacebookOrigin(event.origin)) return;
      const parsed = parseEmbeddedSignupMessage(event.data);
      if (!parsed) return;
      if (parsed.event === "CANCEL") {
        submitted.current = false;
        setBusy(false);
        setCode(null);
        setSignup(null);
        setError(
          parsed.currentStep
            ? tRef.current("whatsapp.cancelledStep", {
                step: parsed.currentStep,
              })
            : tRef.current("whatsapp.cancelled"),
        );
        return;
      }
      if (parsed.event === "ERROR") {
        submitted.current = false;
        setBusy(false);
        setCode(null);
        setSignup(null);
        setError(
          parsed.errorMessage
            ? tRef.current("whatsapp.metaRefused", {
                message: parsed.errorMessage,
              })
            : tRef.current("whatsapp.metaSignupError"),
        );
        return;
      }
      if (!isEmbeddedSignupCompletionEvent(parsed.event)) return;
      if (!parsed.wabaId || !parsed.phoneNumberId) {
        submitted.current = false;
        setBusy(false);
        setCode(null);
        setSignup(null);
        setError(
          tRef.current(
            parsed.event === "FINISH"
              ? "whatsapp.metaMissingNumber"
              : "whatsapp.metaOnlyWaba",
          ),
        );
        return;
      }
      setSignup({
        wabaId: parsed.wabaId,
        phoneNumberId: parsed.phoneNumberId,
      });
    }
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, []);

  // O callback do FB.login e o postMessage chegam em ordem variável; se uma
  // das partes não chegar (ex.: fluxo encerrado sem número), libera a tela.
  useEffect(() => {
    if (!code || signup) return;
    const timeout = window.setTimeout(() => {
      submitted.current = false;
      setBusy(false);
      setCode(null);
      setError(tRef.current("whatsapp.metaMissingSession"));
    }, 12000);
    return () => window.clearTimeout(timeout);
  }, [code, signup]);

  useEffect(() => {
    if (!signup || code) return;
    const timeout = window.setTimeout(() => {
      submitted.current = false;
      setBusy(false);
      setSignup(null);
      setError(tRef.current("whatsapp.metaMissingCode"));
    }, 12000);
    return () => window.clearTimeout(timeout);
  }, [code, signup]);

  useEffect(() => {
    if (!code || !signup || !pin || submitted.current) return;
    submitted.current = true;
    setBusy(true);
    connectWhatsApp({
      code,
      waba_id: signup.wabaId,
      phone_number_id: signup.phoneNumberId,
      pin,
    })
      .then((data) => {
        setConnection(data);
        setNotice(
          data.registration_status === "REGISTERED"
            ? tRef.current("whatsapp.connectedRegistered")
            : tRef.current("whatsapp.connectedUnregistered"),
        );
      })
      .catch((err) => {
        setError(
          err instanceof ApiError
            ? err.message
            : tRef.current("whatsapp.connectError"),
        );
      })
      .finally(() => {
        setBusy(false);
        setCode(null);
        setSignup(null);
      });
  }, [code, signup, pin]);

  async function handleConnect() {
    if (!connection?.embedded_signup.enabled) return;
    const { app_id, config_id, graph_version } = connection.embedded_signup;
    if (!app_id || !config_id) return;
    if (!/^[0-9]{6}$/.test(pin)) {
      setError(t("whatsapp.pinRequired"));
      return;
    }
    setError(null);
    setNotice(null);
    setBusy(true);
    submitted.current = false;
    setCode(null);
    setSignup(null);
    try {
      const sdk = await loadFacebookSdk(app_id, graph_version, t);
      sdk.login(
        (response) => {
          const authCode = response.authResponse?.code;
          if (!authCode) {
            setBusy(false);
            setError(t("whatsapp.loginNotCompleted"));
            return;
          }
          setCode(authCode);
        },
        {
          config_id,
          response_type: "code",
          override_default_response_type: true,
          extras: {
            setup: {},
            sessionInfoVersion: "3",
          },
        },
      );
    } catch (err) {
      setBusy(false);
      setError(
        err instanceof Error ? err.message : t("whatsapp.loginError"),
      );
    }
  }

  async function handleDisconnect() {
    if (!window.confirm(t("whatsapp.disconnectConfirm"))) {
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setConnection(await disconnectWhatsApp());
      setNotice(t("whatsapp.disconnectedNotice"));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("whatsapp.disconnectError"),
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleTestConnect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!connection?.embedded_signup.test_number_enabled) return;
    setError(null);
    setNotice(null);
    const phoneNumberId = testPhoneId.trim();
    const wabaId = testWabaId.trim();
    const accessToken = testToken.trim();
    if (
      !/^[0-9]{5,64}$/.test(phoneNumberId) ||
      !/^[0-9]{5,64}$/.test(wabaId) ||
      accessToken.length < 10
    ) {
      setError(t("whatsapp.testFieldsRequired"));
      return;
    }
    setTestBusy(true);
    try {
      const data = await connectWhatsAppTestNumber({
        phone_number_id: phoneNumberId,
        waba_id: wabaId,
        access_token: accessToken,
      });
      setConnection(data);
      setTestToken("");
      setNotice(t("whatsapp.testConnected"));
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : t("whatsapp.testConnectError"),
      );
    } finally {
      setTestBusy(false);
    }
  }

  const connected = connection?.status === "CONNECTED";
  const registrationKey = connection
    ? REGISTRATION_KEY[connection.registration_status]
    : undefined;

  if (me && !me.whatsapp_enabled) {
    return (
      <div className="page">
        <div className="card">
          <h1>
            {t("whatsapp.disabledTitle", undefined, "WhatsApp indisponível")}
          </h1>
          <p className="subtitle">
            {t(
              "whatsapp.disabledMessage",
              undefined,
              "A integração com o WhatsApp ainda não foi liberada. Assim que estiver disponível, você poderá conectar o número da sua clínica por aqui.",
            )}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>{t("whatsapp.title")}</h1>
          <p>{t("whatsapp.subtitle")}</p>
        </div>
        {connection ? (
          <span
            className={`pill ${connected ? "pill-active" : "pill-muted"}`}
          >
            {connected
              ? t("whatsapp.connected")
              : t("whatsapp.disconnected")}
          </span>
        ) : null}
      </header>

      {error ? <p className="error">{error}</p> : null}
      {notice ? <p className="public-notice">{notice}</p> : null}

      {loading ? (
        <p className="table-empty">{t("whatsapp.loading")}</p>
      ) : connection ? (
        <>
          {!connection.embedded_signup.enabled ? (
            <section className="panel whatsapp-warning">
              <strong>{t("whatsapp.serverNotConfiguredTitle")}</strong>
              <p>{t("whatsapp.serverNotConfiguredText")}</p>
            </section>
          ) : null}

          <section className="panel">
            <div className="panel-title">
              <div>
                <h2>{t("whatsapp.connectionTitle")}</h2>
                <span className="muted-small">
                  {t("whatsapp.tokenNote")}
                </span>
              </div>
            </div>

            {isOwner && connection.embedded_signup.enabled ? (
              <div className="field whatsapp-pin">
                <div className="field-label-row">
                  <label htmlFor="whatsapp-pin">
                    {t("whatsapp.pinLabel")}
                  </label>
                  <InfoHint
                    text={t("whatsapp.pinHint")}
                    label={t("whatsapp.pinHelpLabel")}
                  />
                </div>
                <input
                  id="whatsapp-pin"
                  value={pin}
                  onChange={(event) =>
                    setPin(event.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  inputMode="numeric"
                  autoComplete="new-password"
                  placeholder="000000"
                  maxLength={6}
                />
                <span className="muted-small">{t("whatsapp.pinHelp")}</span>
              </div>
            ) : null}

            {connected ? (
              <>
                <div className="whatsapp-number">
                  <div className="whatsapp-badge">WA</div>
                  <div>
                    <strong>{connection.display_phone_number}</strong>
                    <span>{connection.verified_name ?? "WhatsApp Business"}</span>
                  </div>
                  <span className="pill pill-active">
                    {t("whatsapp.connected")}
                  </span>
                </div>
                <dl className="whatsapp-facts">
                  <div>
                    <dt>{t("whatsapp.connectionType")}</dt>
                    <dd>
                      {connection.is_test_connection
                        ? t("whatsapp.testMode")
                        : t("whatsapp.embeddedSignupMode")}
                    </dd>
                  </div>
                  <div>
                    <dt>WABA</dt>
                    <dd>{connection.waba_id}</dd>
                  </div>
                  <div>
                    <dt>{t("whatsapp.phoneNumberId")}</dt>
                    <dd>{connection.phone_number_id}</dd>
                  </div>
                  <div>
                    <dt>{t("whatsapp.quality")}</dt>
                    <dd>{connection.quality_rating ?? "—"}</dd>
                  </div>
                  <div>
                    <dt>{t("whatsapp.registration")}</dt>
                    <dd>
                      {registrationKey
                        ? t(registrationKey)
                        : connection.registration_status}
                    </dd>
                  </div>
                  <div>
                    <dt>{t("whatsapp.connectedAt")}</dt>
                    <dd>{formatDateTime(connection.connected_at)}</dd>
                  </div>
                </dl>
                {connection.registration_status === "FAILED" ? (
                  <div className="whatsapp-warning whatsapp-registration">
                    <strong>
                      {t("whatsapp.registrationFailedTitle")}
                    </strong>
                    <p>
                      {connection.registration_error ??
                        t("whatsapp.registrationFailedFallback")}{" "}
                      {t("whatsapp.registrationFailedNote")}
                    </p>
                  </div>
                ) : null}
                {isOwner ? (
                  <div className="whatsapp-actions">
                    <button
                      className="button"
                      type="button"
                      onClick={handleConnect}
                      disabled={busy}
                    >
                      {busy
                        ? t("whatsapp.reconnecting")
                        : t("whatsapp.reconnect")}
                    </button>
                    <button
                      className="button button-ghost"
                      type="button"
                      onClick={handleDisconnect}
                      disabled={busy}
                    >
                      {t("whatsapp.disconnect")}
                    </button>
                  </div>
                ) : (
                  <p className="muted-small">
                    {t("whatsapp.ownerOnlyReconnect")}
                  </p>
                )}
              </>
            ) : (
              <>
                <p>{t("whatsapp.noneConnected")}</p>
                {isOwner ? (
                  <button
                    className="button"
                    type="button"
                    onClick={handleConnect}
                    disabled={busy || !connection.embedded_signup.enabled}
                  >
                    {busy
                      ? t("whatsapp.openingMeta")
                      : t("whatsapp.connect")}
                  </button>
                ) : (
                  <p className="muted-small">{t("whatsapp.askOwner")}</p>
                )}
              </>
            )}
          </section>

          {connection.embedded_signup.test_number_enabled ? (
            <section className="panel whatsapp-test-mode">
              <div className="panel-title">
                <div>
                  <h2>{t("whatsapp.testTitle")}</h2>
                  <span className="muted-small">
                    {t("whatsapp.testSubtitle")}
                  </span>
                </div>
              </div>
              {isOwner ? (
                <form onSubmit={handleTestConnect}>
                  <div className="field">
                    <label htmlFor="whatsapp-test-phone-id">
                      {t("whatsapp.testPhoneNumberId")}
                    </label>
                    <input
                      id="whatsapp-test-phone-id"
                      value={testPhoneId}
                      onChange={(event) =>
                        setTestPhoneId(
                          event.target.value.replace(/\D/g, "").slice(0, 64),
                        )
                      }
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder="1508797265648066"
                      maxLength={64}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="whatsapp-test-waba-id">
                      {t("whatsapp.testWabaId")}
                    </label>
                    <input
                      id="whatsapp-test-waba-id"
                      value={testWabaId}
                      onChange={(event) =>
                        setTestWabaId(
                          event.target.value.replace(/\D/g, "").slice(0, 64),
                        )
                      }
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={64}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="whatsapp-test-token">
                      {t("whatsapp.testAccessToken")}
                    </label>
                    <input
                      id="whatsapp-test-token"
                      type="password"
                      value={testToken}
                      onChange={(event) => setTestToken(event.target.value)}
                      autoComplete="off"
                      spellCheck={false}
                      maxLength={4096}
                    />
                  </div>
                  <p className="muted-small">{t("whatsapp.testHint")}</p>
                  <button
                    className="button"
                    type="submit"
                    disabled={testBusy}
                  >
                    {testBusy
                      ? t("whatsapp.testConnecting")
                      : t("whatsapp.testConnect")}
                  </button>
                </form>
              ) : (
                <p className="muted-small">{t("whatsapp.askOwner")}</p>
              )}
            </section>
          ) : null}

          <section className="panel whatsapp-steps">
            <div className="panel-title">
              <div>
                <h2>{t("whatsapp.howItWorksTitle")}</h2>
                <span className="muted-small">
                  {t("whatsapp.howItWorksSubtitle")}
                </span>
              </div>
            </div>
            <ol>
              <li>
                {t("whatsapp.step1Before")}{" "}
                <strong>{t("whatsapp.connect")}</strong>{" "}
                {t("whatsapp.step1After")}
              </li>
              <li>{t("whatsapp.step2")}</li>
              <li>{t("whatsapp.step3")}</li>
            </ol>
            <p className="muted-small">
              {t("whatsapp.isolationNoteBefore")}{" "}
              <Link href="/sora-ia">{t("whatsapp.simulatorLink")}</Link>.
            </p>
          </section>
        </>
      ) : null}
    </div>
  );
}

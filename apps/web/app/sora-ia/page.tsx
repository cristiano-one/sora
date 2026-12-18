"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { AppShell } from "@/components/app-shell";
import { useI18n } from "@/components/i18n-provider";
import {
  ApiError,
  approveAiConversation,
  closeAiConversation,
  confirmAiDraft,
  getAiConversation,
  getAiConversations,
  getAiSummary,
  getBirthdayCredits,
  getMe,
  runBirthdayCredits,
  sendAiCommand,
  sendAiConversationMessage,
  simulateWhatsApp,
  takeoverAiConversation,
  transcribeAiAudio,
  type AiCommandConfirmation,
  type AiConversation,
  type AiConversationDetail,
  type AiDraft,
  type AiSummary,
  type BirthdayCredit,
  type Me,
} from "@/lib/api";
import { formatDateLabel, formatDateOnly, formatTime } from "@/lib/agenda";
import { getActiveLocale } from "@/lib/i18n";
import { formatPrice } from "@/lib/public";

const STATUS_KEY: Record<string, string> = {
  OPEN: "ai.status.OPEN",
  HUMAN: "ai.status.HUMAN",
  CLOSED: "ai.status.CLOSED",
};

const INTENT_KEY: Record<string, string> = {
  booking: "ai.intent.booking",
  my_appointments: "ai.intent.my_appointments",
  prices: "ai.intent.prices",
  human: "ai.intent.human",
  takeover: "ai.intent.takeover",
  greeting: "ai.intent.greeting",
  guardrail: "ai.intent.guardrail",
  fallback: "ai.intent.fallback",
  approval: "ai.intent.approval",
  policy: "ai.intent.policy",
  location: "ai.intent.location",
};

const STATUS_FILTERS = [
  { value: "ALL", labelKey: "ai.filter.ALL" },
  { value: "APPROVAL", labelKey: "ai.filter.APPROVAL" },
  { value: "OPEN", labelKey: "ai.filter.OPEN" },
  { value: "HUMAN", labelKey: "ai.filter.HUMAN" },
  { value: "CLOSED", labelKey: "ai.filter.CLOSED" },
] as const;

type StatusFilter = (typeof STATUS_FILTERS)[number]["value"];

function formatCommandDate(value: string): string {
  return new Intl.DateTimeFormat(getActiveLocale(), {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
}

function Paragraphs({ text }: { text: string }) {
  return (
    <>
      {text.split(/\n{2,}/).map((paragraph, index) => (
        <p key={index}>{paragraph}</p>
      ))}
    </>
  );
}

export default function SoraAiPage() {
  const { t } = useI18n();
  const tRef = useRef(t);
  const [me, setMe] = useState<Me | null>(null);
  const [summary, setSummary] = useState<AiSummary | null>(null);
  const [conversations, setConversations] = useState<AiConversation[]>([]);
  const [credits, setCredits] = useState<BirthdayCredit[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [detail, setDetail] = useState<AiConversationDetail | null>(null);
  const [reply, setReply] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [creditBusy, setCreditBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [simPhone, setSimPhone] = useState("11999999999");
  const [simText, setSimText] = useState(() =>
    t("ai.simMessagePlaceholder"),
  );
  const [simReply, setSimReply] = useState<{
    reply: string;
    intent: string;
  } | null>(null);
  const [simBusy, setSimBusy] = useState(false);
  const [commandText, setCommandText] = useState("");
  const [commandConversationId, setCommandConversationId] = useState<
    string | null
  >(null);
  const [commandBusy, setCommandBusy] = useState(false);
  const [commandReply, setCommandReply] = useState<string | null>(null);
  const [commandDrafts, setCommandDrafts] = useState<AiDraft[]>([]);
  const [commandConfirmation, setCommandConfirmation] =
    useState<AiCommandConfirmation | null>(null);
  const [commandError, setCommandError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const discardRecordingRef = useRef(false);

  useEffect(() => {
    tRef.current = t;
  }, [t]);

  function statusLabel(status: string): string {
    const key = STATUS_KEY[status];
    return key ? t(key) : status;
  }

  function intentLabel(intent: string): string {
    const key = INTENT_KEY[intent];
    return key ? t(key) : intent;
  }

  const isManager = me?.role === "OWNER" || me?.role === "ADMIN";
  const visibleConversations =
    statusFilter === "ALL"
      ? conversations
      : statusFilter === "APPROVAL"
        ? conversations.filter(
            (item) => item.needs_approval && item.status !== "CLOSED",
          )
        : conversations.filter((item) => item.status === statusFilter);

  const loadOverview = useCallback(async () => {
    const year = String(new Date().getFullYear());
    const [summaryData, conversationData, creditData] = await Promise.all([
      getAiSummary(),
      getAiConversations(),
      getBirthdayCredits(year),
    ]);
    setSummary(summaryData);
    setConversations(conversationData);
    setCredits(creditData);
    setSelectedId((current) => {
      if (current && conversationData.some((item) => item.id === current)) {
        return current;
      }
      return conversationData[0]?.id ?? null;
    });
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([getMe(), loadOverview()])
      .then(([user]) => {
        if (active) setMe(user);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof ApiError
              ? err.message
              : tRef.current("ai.loadError"),
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadOverview]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    let active = true;
    getAiConversation(selectedId)
      .then((data) => {
        if (active) setDetail(data);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof ApiError
              ? err.message
              : tRef.current("ai.openConversationError"),
          );
        }
      });
    return () => {
      active = false;
    };
  }, [selectedId]);

  useEffect(() => {
    const saved = window.sessionStorage.getItem("sora-command-conversation");
    if (saved) setCommandConversationId(saved);
  }, []);

  useEffect(() => {
    if (commandConversationId) {
      window.sessionStorage.setItem(
        "sora-command-conversation",
        commandConversationId,
      );
    } else {
      window.sessionStorage.removeItem("sora-command-conversation");
    }
  }, [commandConversationId]);

  async function reloadConversation(id: string) {
    const [data] = await Promise.all([getAiConversation(id), loadOverview()]);
    setDetail(data);
  }

  async function handleTakeover() {
    if (!detail) return;
    setSaving(true);
    setError(null);
    try {
      await takeoverAiConversation(detail.id);
      await reloadConversation(detail.id);
      setNotice(t("ai.takeoverNotice"));
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : t("ai.takeoverError"),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleApprove() {
    if (!detail) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await approveAiConversation(detail.id);
      await reloadConversation(detail.id);
      setNotice(t("ai.approveNotice"));
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : t("ai.approveError"),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleSimulate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!simPhone.trim() || !simText.trim()) return;
    setSimBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await simulateWhatsApp({
        phone: simPhone.trim(),
        text: simText.trim(),
      });
      setSimReply({ reply: result.reply, intent: result.intent });
      setSelectedId(result.conversation_id);
      await loadOverview();
      setNotice(t("ai.simulateNotice"));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("ai.simulateError"),
      );
    } finally {
      setSimBusy(false);
    }
  }

  async function submitCommand(value: string) {
    const text = value.trim();
    if (!text) return;
    setCommandBusy(true);
    setCommandError(null);
    setCommandReply(null);
    setCommandDrafts([]);
    setCommandConfirmation(null);
    try {
      let result;
      try {
        result = await sendAiCommand(text, commandConversationId);
      } catch (err) {
        if (
          err instanceof ApiError &&
          err.status === 422 &&
          commandConversationId
        ) {
          // Conversa antiga inválida (ex.: storage de versão anterior):
          // recomeça sem o id em vez de devolver 422 ao usuário.
          setCommandConversationId(null);
          result = await sendAiCommand(text, null);
        } else {
          throw err;
        }
      }
      setCommandConversationId(result.conversation_id);
      setCommandReply(result.reply);
      setCommandDrafts(result.drafts);
      setCommandText("");
    } catch (err) {
      setCommandError(
        err instanceof ApiError
          ? err.message
          : t("ai.commandError"),
      );
    } finally {
      setCommandBusy(false);
    }
  }

  async function handleCommand(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await submitCommand(commandText);
  }

  function startNewConversation() {
    setCommandConversationId(null);
    setCommandReply(null);
    setCommandDrafts([]);
    setCommandConfirmation(null);
    setCommandError(null);
    setCommandText("");
  }

  async function handleConfirmDraft(draft: AiDraft) {
    setCommandBusy(true);
    setCommandError(null);
    try {
      const result = await confirmAiDraft(draft.id);
      setCommandConfirmation(result);
      setCommandDrafts((current) =>
        current.filter((item) => item.id !== draft.id),
      );
      await loadOverview();
    } catch (err) {
      setCommandError(
        err instanceof ApiError
          ? err.message
          : t("ai.confirmError"),
      );
    } finally {
      setCommandBusy(false);
    }
  }

  async function startRecording() {
    if (recording || transcribing) return;
    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setCommandError(t("ai.audioUnsupported"));
      return;
    }
    setCommandError(null);
    discardRecordingRef.current = false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const candidates = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
        "audio/ogg;codecs=opus",
      ];
      const mimeType =
        typeof MediaRecorder.isTypeSupported === "function"
          ? candidates.find((type) => MediaRecorder.isTypeSupported(type))
          : undefined;
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) audioChunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        setRecording(false);
        setTranscribing(false);
        setCommandError(t("ai.recordError"));
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || mimeType || "audio/webm",
        });
        audioChunksRef.current = [];
        if (blob.size === 0) {
          setCommandError(t("ai.audioEmpty"));
          return;
        }
        if (discardRecordingRef.current) {
          discardRecordingRef.current = false;
          return;
        }
        setTranscribing(true);
        try {
          const result = await transcribeAiAudio(blob);
          if (discardRecordingRef.current) {
            discardRecordingRef.current = false;
            return;
          }
          setCommandText(result.text);
          void submitCommand(result.text);
        } catch (err) {
          console.error("Falha ao transcrever áudio", err);
          setCommandError(
            err instanceof ApiError
              ? err.message
              : err instanceof Error
                ? err.message
                : t("ai.transcribeError"),
          );
        } finally {
          setTranscribing(false);
        }
      };
      recorder.start();
      recorderRef.current = recorder;
      setRecording(true);
    } catch {
      setCommandError(t("ai.micError"));
    }
  }

  function stopRecording() {
    if (!recorderRef.current) return;
    recorderRef.current.stop();
    recorderRef.current = null;
    setRecording(false);
  }

  function cancelRecording() {
    discardRecordingRef.current = true;
    if (recorderRef.current) {
      try {
        recorderRef.current.stop();
      } catch {
        // Ignora falha ao descartar o áudio.
      }
      recorderRef.current = null;
    }
    setRecording(false);
    setTranscribing(false);
  }

  async function handleSend(event: FormEvent<HTMLFormElement>) {    event.preventDefault();
    if (!detail || !reply.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await sendAiConversationMessage(detail.id, reply.trim());
      setReply("");
      await reloadConversation(detail.id);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : t("ai.sendError"),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleClose() {
    if (!detail) return;
    setSaving(true);
    setError(null);
    try {
      await closeAiConversation(detail.id);
      await reloadConversation(detail.id);
      setNotice(t("ai.closeNotice"));
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : t("ai.closeError"),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleRunCredits() {
    setCreditBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await runBirthdayCredits();
      await loadOverview();
      setNotice(
        result.created > 0
          ? t("ai.creditsCreated", {
              count: result.created,
              amount: result.total_amount,
            })
          : t("ai.noNewBirthdays"),
      );
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("ai.creditsError"),
      );
    } finally {
      setCreditBusy(false);
    }
  }

  if (!isManager && me) {
    return (
      <AppShell>
        <div className="page">
          <p className="error">{t("ai.restricted")}</p>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="page">
        <header className="page-header">
          <div>
            <h1>{t("ai.title")}</h1>
            <p>{t("ai.subtitle")}</p>
          </div>
          <div className="page-actions">
            <Link className="button button-ghost" href="/configuracoes">
              {t("ai.configureAgent")}
            </Link>
          </div>
        </header>

        {error ? <p className="error">{error}</p> : null}
        {notice ? <p className="public-notice">{notice}</p> : null}

        <section className="stats">
          <article className="stat">
            <div className="stat-label">{t("ai.statAgentLabel")}</div>
            <div className="stat-value">{summary?.agent_name ?? "Sora"}</div>
            <div className="stat-note">{t("ai.statAgentNote")}</div>
          </article>
          <article className="stat">
            <div className="stat-label">{t("ai.statOpenLabel")}</div>
            <div className="stat-value">
              {summary?.open_conversations ?? "—"}
            </div>
            <div className="stat-note">{t("ai.statOpenNote")}</div>
          </article>
          <article className="stat">
            <div className="stat-label">{t("ai.statHumanLabel")}</div>
            <div className="stat-value">
              {summary?.human_conversations ?? "—"}
            </div>
            <div className="stat-note">{t("ai.statHumanNote")}</div>
          </article>
          <article className="stat">
            <div className="stat-label">{t("ai.statApprovalsLabel")}</div>
            <div className="stat-value">
              {summary?.approvals_pending ?? "—"}
            </div>
            <div className="stat-note">{t("ai.statApprovalsNote")}</div>
          </article>
          <article className="stat">
            <div className="stat-label">{t("ai.statMessagesLabel")}</div>
            <div className="stat-value">{summary?.messages_today ?? "—"}</div>
            <div className="stat-note">
              {t("ai.statMessagesNote", {
                count: summary?.appointments_today ?? 0,
              })}
            </div>
          </article>
        </section>

        <section className="panel ai-command">
          <div className="panel-title">
            <div>
              <h2>{t("ai.commandTitle")}</h2>
              <span className="muted-small">
                {t("ai.commandSubtitle")}
              </span>
            </div>
            <span className="pill pill-active">{t("ai.brand")}</span>
          </div>

          <form className="ai-command-form" onSubmit={handleCommand}>
            <div className="field">
              <label htmlFor="command-text">{t("ai.commandLabel")}</label>
              <textarea
                id="command-text"
                value={commandText}
                onChange={(event) => setCommandText(event.target.value)}
                placeholder={t("ai.commandPlaceholder")}
                rows={3}
                maxLength={2000}
              />
            </div>
            <div className="ai-command-actions">
              <button
                className="button button-ghost"
                type="button"
                onClick={recording ? stopRecording : startRecording}
                disabled={commandBusy || transcribing}
              >
                {recording
                  ? t("ai.stopRecording")
                  : transcribing
                    ? t("ai.transcribing")
                    : t("ai.recordAudio")}
              </button>
              {recording || transcribing ? (
                <button
                  className="button button-ghost button-danger"
                  type="button"
                  onClick={cancelRecording}
                  disabled={commandBusy}
                >
                  {t("ai.cancel")}
                </button>
              ) : null}
              <button
                className="button"
                type="submit"
                disabled={commandBusy || transcribing || !commandText.trim()}
              >
                {commandBusy ? t("ai.consulting") : t("ai.sendCommand")}
              </button>
              <button
                className="button button-ghost"
                type="button"
                onClick={startNewConversation}
                disabled={commandBusy || recording || transcribing}
              >
                {t("ai.newConversation")}
              </button>
            </div>
          </form>

          {commandError ? <p className="error">{commandError}</p> : null}

          {commandReply ? (
            <div className="ai-command-reply">
              <strong>{t("ai.brand")}</strong>
              <Paragraphs text={commandReply} />
            </div>
          ) : null}

          {commandDrafts.length > 0 ? (
            <div className="ai-drafts">
              <strong>{t("ai.pendingActions")}</strong>
              {commandDrafts.map((draft) => (
                <div className="ai-draft" key={draft.id}>
                  <span>{draft.summary}</span>
                  <button
                    className="button button-small"
                    type="button"
                    onClick={() => handleConfirmDraft(draft)}
                    disabled={commandBusy}
                  >
                    {t("ai.confirm")}
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          {commandConfirmation ? (
            <div
              className={`ai-command-confirmation ${
                commandConfirmation.status === "CANCELLED"
                  ? "is-cancelled"
                  : "is-success"
              }`}
            >
              <strong>
                {commandConfirmation.status === "CANCELLED" ? "✕" : "✓"}{" "}
                {commandConfirmation.message}
              </strong>
              <span>
                {commandConfirmation.service_name} ·{" "}
                {commandConfirmation.client_name}
              </span>
              <span>
                {commandConfirmation.collaborator_name} ·{" "}
                {formatCommandDate(commandConfirmation.starts_at)}
              </span>
            </div>
          ) : null}
        </section>

        <section className="panel ai-simulator">
          <div className="panel-title">
            <div>
              <h2>{t("ai.simulatorTitle")}</h2>
              <span className="muted-small">
                {t("ai.simulatorSubtitle")}
              </span>
            </div>
            <span className="pill pill-active">{t("ai.simulatorMock")}</span>
          </div>
          <form className="ai-simulator-form" onSubmit={handleSimulate}>
            <div className="field">
              <label htmlFor="sim-phone">{t("ai.phoneLabel")}</label>
              <input
                id="sim-phone"
                value={simPhone}
                onChange={(event) => setSimPhone(event.target.value)}
                placeholder="11999999999"
                inputMode="tel"
              />
            </div>
            <div className="field">
              <label htmlFor="sim-text">{t("ai.messageLabel")}</label>
              <input
                id="sim-text"
                value={simText}
                onChange={(event) => setSimText(event.target.value)}
                placeholder={t("ai.simMessagePlaceholder")}
              />
            </div>
            <button className="button" type="submit" disabled={simBusy}>
              {simBusy ? t("ai.simulating") : t("ai.sendSimulation")}
            </button>
          </form>
          {simReply ? (
            <div className="ai-simulator-reply">
              <strong>
                {t("ai.brand")} · {intentLabel(simReply.intent)}
              </strong>
              <Paragraphs text={simReply.reply} />
            </div>
          ) : (
            <p className="muted-small">{t("ai.simulatorHint")}</p>
          )}
        </section>

        <div className="ai-layout">
          <section className="panel ai-conversations">
            <div className="panel-title">
              <h2>{t("ai.conversationsTitle")}</h2>
              <span className="muted-small">
                {visibleConversations.length}/{conversations.length}
              </span>
            </div>
            <div className="ai-filters">
              {STATUS_FILTERS.map((filter) => (
                <button
                  key={filter.value}
                  className={`pill ${
                    statusFilter === filter.value ? "pill-active" : ""
                  }`}
                  type="button"
                  onClick={() => setStatusFilter(filter.value)}
                >
                  {t(filter.labelKey)}
                </button>
              ))}
            </div>
            {loading ? (
              <p className="table-empty">{t("ai.loading")}</p>
            ) : visibleConversations.length === 0 ? (
              <p className="table-empty">{t("ai.noConversations")}</p>
            ) : (
              visibleConversations.map((conversation) => (
                <button
                  key={conversation.id}
                  type="button"
                  className={`ai-conversation ${
                    selectedId === conversation.id ? "active" : ""
                  }`}
                  onClick={() => setSelectedId(conversation.id)}
                >
                  <div className="ai-conversation-head">
                    <strong>
                      {conversation.client_name ?? conversation.phone}
                    </strong>
                    <span
                      className={`pill ${
                        conversation.status === "HUMAN"
                          ? "pill-blocked"
                          : conversation.status === "CLOSED"
                            ? ""
                            : "pill-active"
                      }`}
                    >
                      {statusLabel(conversation.status)}
                    </span>
                  </div>
                  {conversation.needs_approval ? (
                    <span className="ai-approval-tag">
                      {t("ai.approvalPending")}
                    </span>
                  ) : null}
                  {conversation.last_intent ? (
                    <span className="ai-intent-tag">
                      {intentLabel(conversation.last_intent)}
                    </span>
                  ) : null}
                  <span className="ai-preview">
                    {conversation.last_message ?? t("ai.noMessages")}
                  </span>
                  <span className="ai-time">
                    {formatTime(conversation.last_message_at)}
                  </span>
                </button>
              ))
            )}

            <div className="ai-birthdays">
              <div className="panel-title">
                <h2>{t("ai.birthdaysTitle")}</h2>
              </div>
              {summary && summary.birthdays.length > 0 ? (
                summary.birthdays.map((birthday) => (
                  <div className="ai-birthday" key={birthday.client_id}>
                    <div>
                      <strong>{birthday.full_name}</strong>
                      <span className="muted-small">
                        {formatDateOnly(birthday.birth_date)}
                      </span>
                    </div>
                    <span className="pill pill-active">
                      {birthday.days_until === 0
                        ? t("ai.birthdayToday")
                        : t("ai.birthdayInDays", {
                            days: birthday.days_until,
                          })}
                    </span>
                  </div>
                ))
              ) : (
                <p className="muted-small">{t("ai.noBirthdays")}</p>
              )}
            </div>

            <div className="ai-birthdays">
              <div className="panel-title">
                <h2>{t("ai.creditsTitle")}</h2>
                <button
                  className="button button-ghost button-small"
                  type="button"
                  onClick={handleRunCredits}
                  disabled={creditBusy}
                >
                  {creditBusy ? t("ai.generating") : t("ai.generateCredits")}
                </button>
              </div>
              {credits.length > 0 ? (
                credits.map((credit) => (
                  <div className="ai-birthday" key={credit.id}>
                    <div>
                      <strong>{credit.client_name}</strong>
                      <span className="muted-small">
                        {t("ai.creditValidUntil", {
                          date: formatDateOnly(credit.expires_at),
                          amount: credit.used_amount,
                        })}
                      </span>
                    </div>
                    <span className="pill pill-active">
                      {formatPrice(credit.amount)}
                    </span>
                  </div>
                ))
              ) : (
                <p className="muted-small">{t("ai.noCredits")}</p>
              )}
            </div>
          </section>

          <section className="panel ai-chat">
            {!detail ? (
              <p className="table-empty">{t("ai.selectConversation")}</p>
            ) : (
              <>
                <div className="ai-chat-head">
                  <div>
                    <h2>{detail.client_name ?? detail.phone}</h2>
                    <p className="muted-small">
                      {detail.phone} ·{" "}
                      {summary?.date ? formatDateLabel(summary.date) : ""}
                    </p>
                  </div>
                  <div className="ai-chat-actions">
                    {detail.needs_approval ? (
                      <button
                        className="button button-small"
                        type="button"
                        onClick={handleApprove}
                        disabled={saving}
                      >
                        {t("ai.approveException")}
                      </button>
                    ) : null}
                    {detail.status === "OPEN" ? (
                      <button
                        className="button button-ghost button-small"
                        type="button"
                        onClick={handleTakeover}
                        disabled={saving}
                      >
                        {t("ai.takeover")}
                      </button>
                    ) : null}
                    {detail.status !== "CLOSED" ? (
                      <button
                        className="button button-ghost button-small"
                        type="button"
                        onClick={handleClose}
                        disabled={saving}
                      >
                        {t("ai.close")}
                      </button>
                    ) : null}
                  </div>
                </div>

                {detail.needs_approval ? (
                  <div className="ai-approval-card">
                    <strong>{t("ai.needsApproval")}</strong>
                    <p>
                      {detail.approval_note ?? t("ai.approvalFallback")}
                    </p>
                  </div>
                ) : null}

                <div className="ai-messages">
                  {detail.messages.map((message) => (
                    <div
                      key={message.id}
                      className={`ai-bubble ${
                        message.direction === "OUTBOUND"
                          ? "ai-bubble-out"
                          : "ai-bubble-in"
                      }`}
                    >
                      <p>{message.content}</p>
                      <span>
                        {formatTime(message.created_at)}
                        {message.intent
                          ? ` · ${intentLabel(message.intent)}`
                          : ""}
                      </span>
                    </div>
                  ))}
                </div>

                {detail.status !== "CLOSED" ? (
                  <form className="ai-reply" onSubmit={handleSend}>
                    <input
                      aria-label={t("ai.replyAria")}
                      value={reply}
                      onChange={(event) => setReply(event.target.value)}
                      placeholder={t("ai.replyPlaceholder")}
                      maxLength={2000}
                    />
                    <button
                      className="button"
                      type="submit"
                      disabled={saving || !reply.trim()}
                    >
                      {saving ? t("ai.sending") : t("ai.send")}
                    </button>
                  </form>
                ) : (
                  <p className="muted-small">{t("ai.closedNote")}</p>
                )}
              </>
            )}
          </section>
        </div>

        <p className="public-note ai-note">{t("ai.mockNote")}</p>
      </div>
    </AppShell>
  );
}

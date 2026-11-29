"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { AppShell } from "@/components/app-shell";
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
import { formatPrice } from "@/lib/public";

const STATUS_LABEL: Record<string, string> = {
  OPEN: "SORA IA",
  HUMAN: "Atendimento humano",
  CLOSED: "Encerrada",
};

const INTENT_LABEL: Record<string, string> = {
  booking: "Agendamento",
  my_appointments: "Meus agendamentos",
  prices: "Preços",
  human: "Escalado para humano",
  takeover: "Atendimento humano",
  greeting: "Saudação",
  guardrail: "Guardrail",
  fallback: "Dúvida",
  approval: "Aprovação",
  policy: "Política",
  location: "Endereço",
};

const STATUS_FILTERS = [
  { value: "ALL", label: "Todas" },
  { value: "APPROVAL", label: "Aprovações" },
  { value: "OPEN", label: "SORA IA" },
  { value: "HUMAN", label: "Humano" },
  { value: "CLOSED", label: "Encerradas" },
] as const;

type StatusFilter = (typeof STATUS_FILTERS)[number]["value"];

function formatCommandDate(value: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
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
  const [simText, setSimText] = useState("Oi, quero agendar um horário");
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
              : "Falha ao carregar a central.",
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
            err instanceof ApiError ? err.message : "Falha ao abrir conversa.",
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
      setNotice("Atendimento assumido pela equipe.");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Falha ao assumir conversa.",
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
      setNotice("Exceção aprovada e conversa devolvida à SORA IA.");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Falha ao aprovar exceção.",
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
      setNotice("Mensagem simulada e conversa atualizada.");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Falha ao simular mensagem.",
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
          : "Não foi possível executar o comando.",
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
          : "Não foi possível confirmar a ação.",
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
      setCommandError("Seu navegador não suporta gravação de áudio.");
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
        setCommandError("Falha na gravação do áudio. Tente novamente.");
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || mimeType || "audio/webm",
        });
        audioChunksRef.current = [];
        if (blob.size === 0) {
          setCommandError("O áudio gravado ficou vazio. Tente novamente.");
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
                : "Não foi possível transcrever o áudio.",
          );
        } finally {
          setTranscribing(false);
        }
      };
      recorder.start();
      recorderRef.current = recorder;
      setRecording(true);
    } catch {
      setCommandError("Não foi possível acessar o microfone.");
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
        err instanceof ApiError ? err.message : "Falha ao enviar mensagem.",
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
      setNotice("Conversa encerrada.");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Falha ao encerrar conversa.",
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
          ? `${result.created} crédito(s) gerado(s) · R$ ${result.total_amount}`
          : "Nenhum aniversariante novo para creditar.",
      );
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Falha ao gerar créditos de aniversário.",
      );
    } finally {
      setCreditBusy(false);
    }
  }

  if (!isManager && me) {
    return (
      <AppShell>
        <div className="page">
          <p className="error">Apenas dono ou administrador acessa a SORA IA.</p>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="page">
        <header className="page-header">
          <div>
            <h1>SORA IA &amp; Conversas</h1>
            <p>
              Resumo do atendente virtual, histórico do WhatsApp e escalonamento
              para humano.
            </p>
          </div>
          <div className="page-actions">
            <Link className="button button-ghost" href="/configuracoes">
              Configurar agente
            </Link>
          </div>
        </header>

        {error ? <p className="error">{error}</p> : null}
        {notice ? <p className="public-notice">{notice}</p> : null}

        <section className="stats">
          <article className="stat">
            <div className="stat-label">Agente</div>
            <div className="stat-value">{summary?.agent_name ?? "Sora"}</div>
            <div className="stat-note">Atendimento automático 24/7</div>
          </article>
          <article className="stat">
            <div className="stat-label">Conversas abertas</div>
            <div className="stat-value">
              {summary?.open_conversations ?? "—"}
            </div>
            <div className="stat-note">Conduzidas pela SORA IA</div>
          </article>
          <article className="stat">
            <div className="stat-label">Precisam de humano</div>
            <div className="stat-value">
              {summary?.human_conversations ?? "—"}
            </div>
            <div className="stat-note">Aguardando a equipe</div>
          </article>
          <article className="stat">
            <div className="stat-label">Aprovações</div>
            <div className="stat-value">
              {summary?.approvals_pending ?? "—"}
            </div>
            <div className="stat-note">Exceções aguardando decisão</div>
          </article>
          <article className="stat">
            <div className="stat-label">Mensagens hoje</div>
            <div className="stat-value">{summary?.messages_today ?? "—"}</div>
            <div className="stat-note">
              {summary?.appointments_today ?? 0} agendamento(s) hoje
            </div>
          </article>
        </section>

        <section className="panel ai-command">
          <div className="panel-title">
            <div>
              <h2>Central de Comando</h2>
              <span className="muted-small">
                Fale ou escreva. A SORA IA consulta a agenda, prepara ações e
                pede sua confirmação antes de executar.
              </span>
            </div>
            <span className="pill pill-active">SORA IA</span>
          </div>

          <form className="ai-command-form" onSubmit={handleCommand}>
            <div className="field">
              <label htmlFor="command-text">Comando</label>
              <textarea
                id="command-text"
                value={commandText}
                onChange={(event) => setCommandText(event.target.value)}
                placeholder="Ex.: qual a agenda de amanhã? / encaixe a Maria com o João amanhã às 15h / gere o resumo financeiro do mês"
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
                  ? "Parar gravação"
                  : transcribing
                    ? "Transcrevendo…"
                    : "Gravar áudio"}
              </button>
              {recording || transcribing ? (
                <button
                  className="button button-ghost button-danger"
                  type="button"
                  onClick={cancelRecording}
                  disabled={commandBusy}
                >
                  Cancelar
                </button>
              ) : null}
              <button
                className="button"
                type="submit"
                disabled={commandBusy || transcribing || !commandText.trim()}
              >
                {commandBusy ? "Consultando…" : "Enviar comando"}
              </button>
              <button
                className="button button-ghost"
                type="button"
                onClick={startNewConversation}
                disabled={commandBusy || recording || transcribing}
              >
                Nova conversa
              </button>
            </div>
          </form>

          {commandError ? <p className="error">{commandError}</p> : null}

          {commandReply ? (
            <div className="ai-command-reply">
              <strong>SORA IA</strong>
              <Paragraphs text={commandReply} />
            </div>
          ) : null}

          {commandDrafts.length > 0 ? (
            <div className="ai-drafts">
              <strong>Ações aguardando confirmação</strong>
              {commandDrafts.map((draft) => (
                <div className="ai-draft" key={draft.id}>
                  <span>{draft.summary}</span>
                  <button
                    className="button button-small"
                    type="button"
                    onClick={() => handleConfirmDraft(draft)}
                    disabled={commandBusy}
                  >
                    Confirmar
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
              <h2>Simulador WhatsApp</h2>
              <span className="muted-small">
                Teste o fluxo agora, sem cadastro na Meta e sem enviar mensagem
                real.
              </span>
            </div>
            <span className="pill pill-active">mock</span>
          </div>
          <form className="ai-simulator-form" onSubmit={handleSimulate}>
            <div className="field">
              <label htmlFor="sim-phone">Telefone</label>
              <input
                id="sim-phone"
                value={simPhone}
                onChange={(event) => setSimPhone(event.target.value)}
                placeholder="11999999999"
                inputMode="tel"
              />
            </div>
            <div className="field">
              <label htmlFor="sim-text">Mensagem</label>
              <input
                id="sim-text"
                value={simText}
                onChange={(event) => setSimText(event.target.value)}
                placeholder="Oi, quero agendar um horário"
              />
            </div>
            <button className="button" type="submit" disabled={simBusy}>
              {simBusy ? "Simulando…" : "Enviar simulação"}
            </button>
          </form>
          {simReply ? (
            <div className="ai-simulator-reply">
              <strong>SORA IA · {INTENT_LABEL[simReply.intent] ?? simReply.intent}</strong>
              <Paragraphs text={simReply.reply} />
            </div>
          ) : (
            <p className="muted-small">
              Use um telefone existente para testar “meus agendamentos” ou um
              novo para testar saudação, preços e link mágico.
            </p>
          )}
        </section>

        <div className="ai-layout">
          <section className="panel ai-conversations">
            <div className="panel-title">
              <h2>Conversas</h2>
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
                  {filter.label}
                </button>
              ))}
            </div>
            {loading ? (
              <p className="table-empty">Carregando…</p>
            ) : visibleConversations.length === 0 ? (
              <p className="table-empty">
                Nenhuma conversa neste filtro.
              </p>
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
                      {STATUS_LABEL[conversation.status] ?? conversation.status}
                    </span>
                  </div>
                  {conversation.needs_approval ? (
                    <span className="ai-approval-tag">Aprovação pendente</span>
                  ) : null}
                  {conversation.last_intent ? (
                    <span className="ai-intent-tag">
                      {INTENT_LABEL[conversation.last_intent] ??
                        conversation.last_intent}
                    </span>
                  ) : null}
                  <span className="ai-preview">
                    {conversation.last_message ?? "Sem mensagens"}
                  </span>
                  <span className="ai-time">
                    {formatTime(conversation.last_message_at)}
                  </span>
                </button>
              ))
            )}

            <div className="ai-birthdays">
              <div className="panel-title">
                <h2>Aniversários (7 dias)</h2>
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
                        ? "hoje"
                        : `em ${birthday.days_until}d`}
                    </span>
                  </div>
                ))
              ) : (
                <p className="muted-small">Nenhum aniversariante próximo.</p>
              )}
            </div>

            <div className="ai-birthdays">
              <div className="panel-title">
                <h2>Créditos gerados</h2>
                <button
                  className="button button-ghost button-small"
                  type="button"
                  onClick={handleRunCredits}
                  disabled={creditBusy}
                >
                  {creditBusy ? "Gerando…" : "Gerar créditos"}
                </button>
              </div>
              {credits.length > 0 ? (
                credits.map((credit) => (
                  <div className="ai-birthday" key={credit.id}>
                    <div>
                      <strong>{credit.client_name}</strong>
                      <span className="muted-small">
                        válido até {formatDateOnly(credit.expires_at)} · usado{" "}
                        {credit.used_amount}
                      </span>
                    </div>
                    <span className="pill pill-active">
                      {formatPrice(credit.amount)}
                    </span>
                  </div>
                ))
              ) : (
                <p className="muted-small">
                  Nenhum crédito gerado neste ano. Configure o valor em
                  Configurações.
                </p>
              )}
            </div>
          </section>

          <section className="panel ai-chat">
            {!detail ? (
              <p className="table-empty">
                Selecione uma conversa para ver o histórico.
              </p>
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
                        Aprovar exceção
                      </button>
                    ) : null}
                    {detail.status === "OPEN" ? (
                      <button
                        className="button button-ghost button-small"
                        type="button"
                        onClick={handleTakeover}
                        disabled={saving}
                      >
                        Assumir conversa
                      </button>
                    ) : null}
                    {detail.status !== "CLOSED" ? (
                      <button
                        className="button button-ghost button-small"
                        type="button"
                        onClick={handleClose}
                        disabled={saving}
                      >
                        Encerrar
                      </button>
                    ) : null}
                  </div>
                </div>

                {detail.needs_approval ? (
                  <div className="ai-approval-card">
                    <strong>Precisa de aprovação</strong>
                    <p>{detail.approval_note ?? "Exceção solicitada pelo cliente."}</p>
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
                          ? ` · ${
                              INTENT_LABEL[message.intent] ?? message.intent
                            }`
                          : ""}
                      </span>
                    </div>
                  ))}
                </div>

                {detail.status !== "CLOSED" ? (
                  <form className="ai-reply" onSubmit={handleSend}>
                    <input
                      aria-label="Resposta"
                      value={reply}
                      onChange={(event) => setReply(event.target.value)}
                      placeholder="Escreva uma resposta como recepção…"
                      maxLength={2000}
                    />
                    <button
                      className="button"
                      type="submit"
                      disabled={saving || !reply.trim()}
                    >
                      {saving ? "Enviando…" : "Enviar"}
                    </button>
                  </form>
                ) : (
                  <p className="muted-small">
                    Conversa encerrada. O histórico permanece disponível.
                  </p>
                )}
              </>
            )}
          </section>
        </div>

        <p className="public-note ai-note">
          Canal mock: o envio real pelo WhatsApp e o LLM (PydanticAI) entram na
          integração final. As respostas atuais são determinísticas e passam
          pelos guardrails Zero-Leak.
        </p>
      </div>
    </AppShell>
  );
}

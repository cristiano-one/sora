import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ScrollViewInstance,
} from "react-native";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from "expo-audio";

import {
  ApiError,
  confirmAiDraft,
  sendAiCommand,
  transcribeAiAudio,
  type AiCommandConfirmation,
  type AiDraft,
  type Me,
} from "../api";
import { VoiceConversationModal } from "../components/VoiceConversationModal";
import { formatIsoDate, formatTime } from "../format";
import { colors, ROLE_LABEL } from "../theme";
import type { ChatMessage } from "../voice";

const EXAMPLES = [
  "Qual a agenda de hoje?",
  "Quais horários livres amanhã para corte?",
  "Encaixe a Maria amanhã às 15h com o João",
  "Gere o resumo financeiro do mês",
];

const DICTATION_OPTIONS = {
  ...RecordingPresets.HIGH_QUALITY,
  isMeteringEnabled: false,
};

type VoiceSessionResult = {
  messages: ChatMessage[];
  drafts: AiDraft[];
  confirmation: AiCommandConfirmation | null;
};

type CommandScreenProps = {
  me: Me;
  messages: ChatMessage[];
  setMessages: Dispatch<SetStateAction<ChatMessage[]>>;
  conversationId: string | null;
  setConversationId: Dispatch<SetStateAction<string | null>>;
};

export function CommandScreen({
  me,
  messages,
  setMessages,
  conversationId,
  setConversationId,
}: CommandScreenProps) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [drafts, setDrafts] = useState<AiDraft[]>([]);
  const [confirmation, setConfirmation] =
    useState<AiCommandConfirmation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const recorder = useAudioRecorder(DICTATION_OPTIONS);
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const discardDictationRef = useRef(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 80);
    return () => clearTimeout(timer);
  }, [messages.length, drafts.length, confirmation, error]);

  async function startDictation() {
    if (busy || transcribing || recording) return;
    setError(null);
    discardDictationRef.current = false;
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        setError("Permita o acesso ao microfone para ditar comandos.");
        return;
      }
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setRecording(true);
    } catch {
      setError("Não foi possível iniciar a gravação.");
    }
  }

  async function stopDictation() {
    if (!recording) return;
    try {
      await recorder.stop();
      setRecording(false);
      const uri = recorder.uri;
      if (!uri) {
        setError("Não foi possível obter o áudio gravado.");
        return;
      }
      setTranscribing(true);
      try {
        const result = await transcribeAiAudio(uri);
        if (discardDictationRef.current) {
          discardDictationRef.current = false;
          return;
        }
        setText(result.text);
        void handleSend(result.text);
      } catch (err) {
        console.warn("Falha ao transcrever áudio", err);
        setError(
          err instanceof ApiError
            ? err.message
            : err instanceof Error
              ? err.message
              : "Não foi possível transcrever o áudio.",
        );
      } finally {
        setTranscribing(false);
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
        });
      }
    } catch {
      setRecording(false);
      setError("Não foi possível finalizar a gravação.");
    }
  }

  async function cancelDictation() {
    discardDictationRef.current = true;
    if (recording) {
      try {
        await recorder.stop();
      } catch {
        // Ignora falha ao descartar o áudio.
      }
      setRecording(false);
    }
    setTranscribing(false);
    await setAudioModeAsync({
      allowsRecording: false,
      playsInSilentMode: true,
    });
  }

  function appendMessage(role: ChatMessage["role"], value: string) {
    setMessages((current) => [
      ...current,
      {
        id: `${Date.now()}-${current.length}`,
        role,
        text: value,
      },
    ]);
  }

  async function handleSend(valueOverride?: string) {
    const value = (valueOverride ?? text).trim();
    if (!value) return;
    setBusy(true);
    setError(null);
    setDrafts([]);
    setConfirmation(null);
    appendMessage("user", value);
    try {
      let result;
      try {
        result = await sendAiCommand(value, conversationId);
      } catch (err) {
        if (
          err instanceof ApiError &&
          err.status === 422 &&
          conversationId
        ) {
          // Conversa antiga inválida: recomeça sem o id antes de desistir.
          setConversationId(null);
          result = await sendAiCommand(value, null);
        } else {
          throw err;
        }
      }
      setConversationId(result.conversation_id);
      appendMessage("assistant", result.reply);
      setDrafts(result.drafts);
      setText("");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Não foi possível executar o comando.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirm(draft: AiDraft) {
    setBusy(true);
    setError(null);
    try {
      const result = await confirmAiDraft(draft.id);
      setConfirmation(result);
      appendMessage("assistant", result.message);
      setDrafts((current) => current.filter((item) => item.id !== draft.id));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Não foi possível confirmar a ação.",
      );
    } finally {
      setBusy(false);
    }
  }

  function handleVoiceFinish(result: VoiceSessionResult) {
    if (result.messages.length === 0) {
      setVoiceOpen(false);
      return;
    }
    setMessages((current) => [...current, ...result.messages]);
    setDrafts((current) => {
      const merged = new Map(current.map((draft) => [draft.id, draft]));
      result.drafts.forEach((draft) => merged.set(draft.id, draft));
      return Array.from(merged.values());
    });
    if (result.confirmation) setConfirmation(result.confirmation);
    setVoiceOpen(false);
  }

  function startNewConversation() {
    setConversationId(null);
    setMessages([]);
    setDrafts([]);
    setConfirmation(null);
    setError(null);
    setText("");
  }

  const voiceBusy = busy || recording || transcribing;
  const canSend = Boolean(text.trim()) && !busy && !transcribing;

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={styles.header}>
        <View style={styles.headerTitle}>
          <View style={styles.brandRow}>
            <View style={styles.brandMark}>
              <Text style={styles.brandMarkText}>S</Text>
            </View>
            <View>
              <Text style={styles.title}>SORA IA</Text>
              <Text style={styles.role}>
                {ROLE_LABEL[me.role] ?? me.role}
              </Text>
            </View>
          </View>
        </View>
        <View style={styles.headerActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Abrir conversa por voz"
            onPress={() => setVoiceOpen(true)}
            disabled={voiceBusy}
            style={[
              styles.voicePill,
              voiceBusy && styles.disabled,
            ]}
          >
            <Text style={styles.voicePillIcon}>🎧</Text>
            <Text style={styles.voicePillText}>Voz</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Nova conversa"
            onPress={startNewConversation}
            disabled={voiceBusy}
            style={[styles.newChatButton, voiceBusy && styles.disabled]}
          >
            <Text style={styles.newChatIcon}>＋</Text>
          </Pressable>
        </View>
      </View>

      <ScrollView
        ref={scrollRef}
        style={styles.chat}
        contentContainerStyle={styles.chatContent}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() =>
          scrollRef.current?.scrollToEnd({ animated: true })
        }
      >
        {messages.length === 0 ? (
          <View style={styles.emptyState}>
            <View style={styles.emptyMark}>
              <Text style={styles.emptyMarkText}>S</Text>
            </View>
            <Text style={styles.emptyTitle}>Como posso ajudar?</Text>
            <Text style={styles.emptySubtitle}>
              Pergunte sobre agenda, clientes, serviços, caixa ou comissões.
              Você também pode ditar ou conversar por voz.
            </Text>
            <View style={styles.suggestions}>
              {EXAMPLES.map((example) => (
                <Pressable
                  key={example}
                  accessibilityRole="button"
                  disabled={busy || transcribing}
                  onPress={() => void handleSend(example)}
                  style={[
                    styles.suggestion,
                    (busy || transcribing) && styles.disabled,
                  ]}
                >
                  <Text style={styles.suggestionText}>{example}</Text>
                  <Text style={styles.suggestionArrow}>↗</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : (
          messages.map((message) =>
            message.role === "user" ? (
              <View key={message.id} style={styles.userRow}>
                <View style={styles.userBubble}>
                  <Text style={styles.userText}>{message.text}</Text>
                </View>
              </View>
            ) : (
              <View key={message.id} style={styles.assistantRow}>
                <View style={styles.assistantAvatar}>
                  <Text style={styles.assistantAvatarText}>S</Text>
                </View>
                <View style={styles.assistantContent}>
                  <Text style={styles.assistantLabel}>SORA IA</Text>
                  {message.text.split(/\n{2,}/).map((paragraph, index) => (
                    <Text
                      key={index}
                      style={[
                        styles.assistantText,
                        index > 0 && styles.assistantParagraph,
                      ]}
                    >
                      {paragraph}
                    </Text>
                  ))}
                </View>
              </View>
            ),
          )
        )}

        {drafts.length > 0 ? (
          <View style={styles.draftCard}>
            <Text style={styles.draftTitle}>Ação pendente</Text>
            {drafts.map((draft) => (
              <View key={draft.id} style={styles.draftItem}>
                <Text style={styles.draftSummary}>{draft.summary}</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleConfirm(draft)}
                  disabled={busy}
                  style={[styles.confirmButton, busy && styles.disabled]}
                >
                  <Text style={styles.confirmButtonText}>Confirmar</Text>
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}

        {confirmation ? (
          <View
            style={[
              styles.confirmationCard,
              confirmation.status === "CANCELLED" &&
                styles.confirmationCardCancelled,
            ]}
          >
            <Text
              style={[
                styles.confirmationTitle,
                confirmation.status === "CANCELLED" &&
                  styles.confirmationTitleCancelled,
              ]}
            >
              {confirmation.status === "CANCELLED" ? "✕ " : "✓ "}
              {confirmation.message}
            </Text>
            <Text style={styles.confirmationDetail}>
              {confirmation.service_name} · {confirmation.client_name} ·{" "}
              {confirmation.collaborator_name}
            </Text>
            <Text style={styles.confirmationDetail}>
              {formatIsoDate(confirmation.starts_at)} às{" "}
              {formatTime(confirmation.starts_at)}
            </Text>
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.composerArea}>
        {error ? (
          <View style={styles.errorCard}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {recording ? (
          <View style={styles.statusRow}>
            <View style={styles.recordingDot} />
            <Text style={styles.statusText}>
              Gravando… toque no microfone para parar.
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancelar gravação"
              onPress={() => void cancelDictation()}
              style={styles.cancelDictation}
            >
              <Text style={styles.cancelDictationText}>Cancelar</Text>
            </Pressable>
          </View>
        ) : null}
        {transcribing ? (
          <View style={styles.statusRow}>
            <ActivityIndicator size="small" color={colors.primary} />
            <Text style={styles.statusText}>Transcrevendo o áudio…</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Descartar transcrição"
              onPress={() => void cancelDictation()}
              style={styles.cancelDictation}
            >
              <Text style={styles.cancelDictationText}>Cancelar</Text>
            </Pressable>
          </View>
        ) : null}

        <View style={styles.composer}>
          <TextInput
            style={styles.input}
            value={text}
            onChangeText={setText}
            placeholder="Pergunte à SORA IA…"
            placeholderTextColor={colors.muted}
            multiline
            maxLength={2000}
            editable={!busy}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              recording ? "Parar ditado" : "Ditar comando por voz"
            }
            onPress={recording ? stopDictation : startDictation}
            disabled={busy || transcribing}
            style={[
              styles.micButton,
              recording && styles.micButtonActive,
              (busy || transcribing) && styles.disabled,
            ]}
          >
            {transcribing ? (
              <ActivityIndicator color={colors.primary} size="small" />
            ) : (
              <Text style={styles.micIcon}>{recording ? "■" : "🎙️"}</Text>
            )}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Enviar comando"
            onPress={() => void handleSend()}
            disabled={!canSend}
            style={[styles.sendButton, !canSend && styles.sendButtonDisabled]}
          >
            {busy ? (
              <ActivityIndicator color="#ffffff" size="small" />
            ) : (
              <Text style={styles.sendIcon}>↑</Text>
            )}
          </Pressable>
        </View>

        <Text style={styles.footerHint}>
          Microfone = ditar e enviar. Use Cancelar para descartar o áudio. 🎧
          Voz = conversa em tempo real.
        </Text>
      </View>

      {voiceOpen ? (
        <VoiceConversationModal
          visible
          conversationId={conversationId}
          onConversationId={setConversationId}
          onFinish={handleVoiceFinish}
          onClose={() => setVoiceOpen(false)}
        />
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#ffffff",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 12,
    borderBottomColor: "#eef2f7",
    borderBottomWidth: 1,
    backgroundColor: "#ffffff",
  },
  headerTitle: {
    flex: 1,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  brandMark: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  brandMarkText: {
    color: "#ffffff",
    fontSize: 17,
    fontWeight: "800",
  },
  title: {
    color: colors.text,
    fontSize: 18,
    fontWeight: "800",
    letterSpacing: -0.3,
  },
  role: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: "600",
    marginTop: 1,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  voicePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: colors.primarySoft,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  voicePillIcon: {
    fontSize: 14,
  },
  voicePillText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: "700",
  },
  newChatButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#f1f5f9",
  },
  newChatIcon: {
    color: colors.text,
    fontSize: 19,
    fontWeight: "500",
    marginTop: -1,
  },
  chat: {
    flex: 1,
    backgroundColor: "#ffffff",
  },
  chatContent: {
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 18,
    gap: 18,
  },
  emptyState: {
    alignItems: "center",
    paddingTop: 30,
    paddingHorizontal: 8,
  },
  emptyMark: {
    width: 54,
    height: 54,
    borderRadius: 18,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  emptyMarkText: {
    color: colors.primary,
    fontSize: 25,
    fontWeight: "800",
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 22,
    fontWeight: "800",
    letterSpacing: -0.4,
  },
  emptySubtitle: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
    marginTop: 6,
    maxWidth: 330,
  },
  suggestions: {
    width: "100%",
    marginTop: 22,
    gap: 8,
  },
  suggestion: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 14,
    backgroundColor: "#ffffff",
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  suggestionText: {
    flex: 1,
    color: colors.text,
    fontSize: 13,
    lineHeight: 18,
  },
  suggestionArrow: {
    color: colors.primary,
    fontSize: 15,
    fontWeight: "700",
  },
  userRow: {
    alignItems: "flex-end",
  },
  userBubble: {
    maxWidth: "85%",
    backgroundColor: colors.primary,
    borderRadius: 18,
    borderBottomRightRadius: 5,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  userText: {
    color: "#ffffff",
    fontSize: 14,
    lineHeight: 20,
  },
  assistantRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  assistantAvatar: {
    width: 28,
    height: 28,
    borderRadius: 10,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  assistantAvatarText: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: "800",
  },
  assistantContent: {
    flex: 1,
    paddingTop: 1,
  },
  assistantLabel: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  assistantText: {
    color: colors.text,
    fontSize: 14,
    lineHeight: 21,
  },
  assistantParagraph: {
    marginTop: 8,
  },
  draftCard: {
    borderColor: "#c7d2fe",
    borderWidth: 1,
    borderRadius: 14,
    backgroundColor: "#eef2ff",
    padding: 12,
    gap: 10,
    marginLeft: 38,
  },
  draftTitle: {
    color: colors.primary,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  draftItem: {
    gap: 8,
  },
  draftSummary: {
    color: colors.text,
    fontSize: 13,
    lineHeight: 19,
  },
  confirmButton: {
    backgroundColor: colors.primary,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: "center",
  },
  confirmButtonText: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "700",
  },
  confirmationCard: {
    borderColor: "#bbf7d0",
    borderWidth: 1,
    borderRadius: 14,
    backgroundColor: "#f0fdf4",
    padding: 12,
    marginLeft: 38,
  },
  confirmationCardCancelled: {
    borderColor: "#fecaca",
    backgroundColor: "#fef2f2",
  },
  confirmationTitle: {
    color: colors.success,
    fontSize: 13,
    fontWeight: "700",
    lineHeight: 19,
  },
  confirmationTitleCancelled: {
    color: colors.danger,
  },
  confirmationDetail: {
    color: colors.text,
    fontSize: 12,
    marginTop: 4,
    lineHeight: 17,
  },
  composerArea: {
    borderTopColor: "#eef2f7",
    borderTopWidth: 1,
    backgroundColor: "#ffffff",
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 8,
  },
  errorCard: {
    backgroundColor: "#fef2f2",
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 6,
  },
  errorText: {
    color: colors.danger,
    fontSize: 12,
    lineHeight: 17,
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 4,
    paddingBottom: 6,
  },
  recordingDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.danger,
  },
  statusText: {
    color: colors.muted,
    fontSize: 11,
    flexShrink: 1,
  },
  cancelDictation: {
    marginLeft: "auto",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: "#fef2f2",
  },
  cancelDictationText: {
    color: colors.danger,
    fontSize: 11,
    fontWeight: "700",
  },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 6,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 22,
    backgroundColor: "#f8fafc",
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 6,
  },
  input: {
    flex: 1,
    color: colors.text,
    fontSize: 14,
    lineHeight: 20,
    maxHeight: 120,
    minHeight: 36,
    paddingTop: 7,
    paddingBottom: 7,
    paddingHorizontal: 0,
  },
  micButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primarySoft,
  },
  micButtonActive: {
    backgroundColor: "#fee2e2",
  },
  micIcon: {
    fontSize: 16,
  },
  sendButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primary,
  },
  sendButtonDisabled: {
    backgroundColor: "#cbd5e1",
  },
  sendIcon: {
    color: "#ffffff",
    fontSize: 20,
    fontWeight: "800",
    marginTop: -2,
  },
  footerHint: {
    color: colors.muted,
    fontSize: 10,
    lineHeight: 14,
    textAlign: "center",
    marginTop: 6,
  },
  disabled: {
    opacity: 0.55,
  },
});

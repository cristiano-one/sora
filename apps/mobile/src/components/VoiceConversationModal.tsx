import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
} from "react-native";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from "expo-audio";
import * as Speech from "expo-speech";
import { StatusBar } from "expo-status-bar";

import {
  ApiError,
  confirmAiDraft,
  sendAiCommand,
  transcribeAiAudio,
  type AiCommandConfirmation,
  type AiDraft,
} from "../api";
import { useI18n } from "../I18nProvider";
import type { Locale } from "../i18n";
import { colors } from "../theme";
import {
  cleanTextForSpeech,
  isVoiceConfirmation,
  type ChatMessage,
  type VoicePhase,
  VoiceActivityDetector,
} from "../voice";

const VOICE_RECORDING_OPTIONS = {
  ...RecordingPresets.HIGH_QUALITY,
  isMeteringEnabled: true,
};

const POLL_INTERVAL_MS = 100;

type VoiceSessionResult = {
  messages: ChatMessage[];
  drafts: AiDraft[];
  confirmation: AiCommandConfirmation | null;
};

type Props = {
  visible: boolean;
  conversationId: string | null;
  onConversationId: (id: string) => void;
  onFinish: (result: VoiceSessionResult) => void;
  onClose: () => void;
};

const PHASE_LABEL: Record<
  VoicePhase,
  { key: string; fallback: string }
> = {
  starting: {
    key: "voice.phase.starting",
    fallback: "Preparando microfone…",
  },
  listening: {
    key: "voice.phase.listening",
    fallback: "Ouvindo você…",
  },
  thinking: {
    key: "voice.phase.thinking",
    fallback: "Entendendo e consultando…",
  },
  speaking: {
    key: "voice.phase.speaking",
    fallback: "SORA IA falando…",
  },
  error: {
    key: "voice.phase.error",
    fallback: "Microfone indisponível",
  },
};

const PHASE_HINT: Record<
  VoicePhase,
  { key: string; fallback: string }
> = {
  starting: {
    key: "voice.hint.starting",
    fallback: "Permita o microfone se o sistema pedir.",
  },
  listening: {
    key: "voice.hint.listening",
    fallback: "Fale naturalmente. Faça uma pausa para eu responder.",
  },
  thinking: {
    key: "voice.hint.thinking",
    fallback: "Só um instante.",
  },
  speaking: {
    key: "voice.hint.speaking",
    fallback: "Toque em “Interromper” para falar por cima.",
  },
  error: {
    key: "voice.hint.error",
    fallback: "Feche e tente novamente.",
  },
};

function speechLanguage(locale: Locale): string {
  if (locale === "en-US") return "en";
  if (locale === "es-ES") return "es";
  return Platform.OS === "android" ? "pt" : "pt-BR";
}

function voiceLanguagePrefix(locale: Locale): string {
  if (locale === "en-US") return "en";
  if (locale === "es-ES") return "es";
  return "pt";
}

export function VoiceConversationModal({
  visible,
  conversationId,
  onConversationId,
  onFinish,
  onClose,
}: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [drafts, setDrafts] = useState<AiDraft[]>([]);
  const [confirmation, setConfirmation] =
    useState<AiCommandConfirmation | null>(null);
  const [phase, setPhase] = useState<VoicePhase>("starting");
  const [error, setError] = useState<string | null>(null);
  const [savingDraft, setSavingDraft] = useState<string | null>(null);
  const { t, locale } = useI18n();
  const recorder = useAudioRecorder(VOICE_RECORDING_OPTIONS);

  const messagesRef = useRef<ChatMessage[]>([]);
  const draftsRef = useRef<AiDraft[]>([]);
  const confirmationRef = useRef<AiCommandConfirmation | null>(null);
  const conversationIdRef = useRef<string | null>(conversationId);
  const activeRef = useRef(false);
  const phaseRef = useRef<VoicePhase>("starting");
  const detectorRef = useRef(new VoiceActivityDetector());
  const recordingRef = useRef(false);
  const preparingRef = useRef(false);
  const processingRef = useRef(false);
  const ttsTokenRef = useRef(0);
  const speechTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const messageCounterRef = useRef(0);
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const bars = useMemo(
    () => Array.from({ length: 5 }, () => new Animated.Value(0.3)),
    [],
  );

  const updatePhase = useCallback((next: VoicePhase) => {
    console.log("[voz] fase:", next);
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const appendMessage = useCallback(
    (role: ChatMessage["role"], text: string) => {
      messageCounterRef.current += 1;
      const message: ChatMessage = {
        id: `voice-${Date.now()}-${messageCounterRef.current}`,
        role,
        text,
      };
      messagesRef.current = [...messagesRef.current, message];
      setMessages(messagesRef.current);
    },
    [],
  );

  const stopRecorder = useCallback(async () => {
    if (!recordingRef.current) return;
    recordingRef.current = false;
    try {
      await recorder.stop();
    } catch {
      // O gravador pode já ter sido finalizado por uma interrupção do sistema.
    }
  }, [recorder]);

  const startRecording = useCallback(async () => {
    if (!activeRef.current || preparingRef.current || recordingRef.current) {
      return;
    }
    preparingRef.current = true;
    try {
      detectorRef.current.reset();
      updatePhase("listening");
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
        shouldRouteThroughEarpiece: false,
      });
      try {
        await recorder.prepareToRecordAsync();
      } catch {
        // Após uma interrupção do sistema o recorder pode ficar preparado.
        try {
          await recorder.stop();
        } catch {
          // Ignora: o objetivo é apenas liberar o recorder.
        }
        await recorder.prepareToRecordAsync();
      }
      recorder.record();
      recordingRef.current = true;
      console.log("[voz] microfone gravando");
    } catch (err) {
      console.warn("Falha ao iniciar gravação por voz", err);
      setError(t("voice.micError", "Não foi possível acessar o microfone."));
      updatePhase("error");
    } finally {
      preparingRef.current = false;
    }
  }, [recorder, t, updatePhase]);

  const finishSpeech = useCallback(
    async (token: number) => {
      if (token !== ttsTokenRef.current) return;
      ttsTokenRef.current += 1;
      if (speechTimerRef.current) {
        clearTimeout(speechTimerRef.current);
        speechTimerRef.current = null;
      }
      await Speech.stop();
      if (!activeRef.current) return;
      // Dá tempo para o Android liberar o foco de áudio do TTS.
      await new Promise<void>((resolve) => setTimeout(resolve, 300));
      if (!activeRef.current) return;
      await startRecording();
    },
    [startRecording],
  );

  const speak = useCallback(
    async (text: string) => {
      if (!activeRef.current) return;
      const token = ttsTokenRef.current + 1;
      ttsTokenRef.current = token;
      await stopRecorder();
      updatePhase("speaking");
      try {
        // Libera o microfone antes do TTS. Gravar e falar ao mesmo tempo é
        // instável no Android e fazia a resposta não tocar.
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
          shouldRouteThroughEarpiece: false,
        });
      } catch {
        // O TTS ainda pode funcionar com o modo de áudio anterior.
      }
      await Speech.stop();
      // Dá tempo para o Android liberar o foco de áudio antes do TTS.
      await new Promise<void>((resolve) => setTimeout(resolve, 300));
      const spoken = cleanTextForSpeech(text);
      console.log("[voz] TTS iniciando", spoken.length, "chars");
      const maxDuration = Math.max(
        6000,
        Math.min(45000, spoken.length * 90 + 3000),
      );
      if (speechTimerRef.current) clearTimeout(speechTimerRef.current);
      speechTimerRef.current = setTimeout(() => {
        speechTimerRef.current = null;
        if (token === ttsTokenRef.current) {
          console.warn("[voz] TTS sem callback; liberando o próximo turno");
          void finishSpeech(token);
        }
      }, maxDuration);
      Speech.speak(spoken, {
        language: speechLanguage(locale),
        rate: 1,
        volume: 1,
        useApplicationAudioSession: true,
        onStart: () => {
          console.log("[voz] TTS falando");
        },
        onDone: () => {
          console.log("[voz] TTS concluído");
          if (token === ttsTokenRef.current) void finishSpeech(token);
        },
        onStopped: () => {
          console.log("[voz] TTS interrompido");
          if (token === ttsTokenRef.current) void finishSpeech(token);
        },
        onError: (error) => {
          console.warn("[voz] TTS erro", error);
          if (token !== ttsTokenRef.current) return;
          setError(
            t("voice.speakError", "Não foi possível falar a resposta."),
          );
          void finishSpeech(token);
        },
      });
    },
    [finishSpeech, locale, stopRecorder, t, updatePhase],
  );

  const interruptSpeech = useCallback(async () => {
    if (!activeRef.current || phaseRef.current !== "speaking") return;
    ttsTokenRef.current += 1;
    if (speechTimerRef.current) {
      clearTimeout(speechTimerRef.current);
      speechTimerRef.current = null;
    }
    await Speech.stop();
    await new Promise<void>((resolve) => setTimeout(resolve, 300));
    if (activeRef.current) await startRecording();
  }, [startRecording]);

  const confirmPendingDraft = useCallback(
    async (draft: AiDraft) => {
      if (savingDraft !== null) return;
      setSavingDraft(draft.id);
      setError(null);
      try {
        const result = await confirmAiDraft(draft.id);
        confirmationRef.current = result;
        setConfirmation(result);
        const remaining = draftsRef.current.filter(
          (item) => item.id !== draft.id,
        );
        draftsRef.current = remaining;
        setDrafts(remaining);
        appendMessage("assistant", result.message);
        await speak(result.message);
      } catch (err) {
        setError(
          err instanceof ApiError
            ? err.message
            : t("voice.confirmError", "Não foi possível confirmar a ação."),
        );
      } finally {
        setSavingDraft(null);
      }
    },
    [appendMessage, savingDraft, speak, t],
  );

  const handleUtterance = useCallback(async () => {
    if (!activeRef.current || processingRef.current) return;
    processingRef.current = true;
    try {
      await stopRecorder();
      const uri = recorder.uri;
      if (!uri) {
        await startRecording();
        return;
      }
      updatePhase("thinking");
      const transcription = await transcribeAiAudio(uri);
      const clean = transcription.text.trim();
      console.log("[voz] transcrito", clean.length, "chars");
      if (!clean) {
        await startRecording();
        return;
      }

      appendMessage("user", clean);

      if (draftsRef.current.length > 0 && isVoiceConfirmation(clean)) {
        if (draftsRef.current.length === 1) {
          await confirmPendingDraft(draftsRef.current[0]);
        } else {
          const reply = t(
            "voice.multiplePending",
            "Tenho mais de uma ação pendente. Confirme na tela para escolher.",
          );
          appendMessage("assistant", reply);
          await speak(reply);
        }
        return;
      }

      const result = await sendAiCommand(clean, conversationIdRef.current);
      console.log("[voz] resposta recebida", result.reply.length, "chars");
      conversationIdRef.current = result.conversation_id;
      onConversationId(result.conversation_id);
      draftsRef.current = result.drafts;
      setDrafts(result.drafts);
      appendMessage("assistant", result.reply);
      await speak(result.reply);
    } catch (err) {
      console.warn("Falha no turno de voz", err);
      setError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : t(
                "voice.turnError",
                "Não foi possível concluir o turno de voz.",
              ),
      );
      updatePhase("error");
      if (activeRef.current) await startRecording();
    } finally {
      processingRef.current = false;
    }
  }, [
    appendMessage,
    confirmPendingDraft,
    onConversationId,
    recorder,
    speak,
    startRecording,
    stopRecorder,
    t,
    updatePhase,
  ]);

  const finish = useCallback(() => {
    activeRef.current = false;
    ttsTokenRef.current += 1;
    if (speechTimerRef.current) {
      clearTimeout(speechTimerRef.current);
      speechTimerRef.current = null;
    }
    void Speech.stop();
    void stopRecorder();
    void setAudioModeAsync({
      allowsRecording: false,
      playsInSilentMode: true,
      shouldRouteThroughEarpiece: false,
    });
    onFinish({
      messages: messagesRef.current,
      drafts: draftsRef.current,
      confirmation: confirmationRef.current,
    });
    onClose();
  }, [onClose, onFinish, stopRecorder]);

  useEffect(() => {
    if (!visible) return;
    activeRef.current = true;

    let cancelled = false;
    (async () => {
      try {
        const permission = await requestRecordingPermissionsAsync();
        if (!permission.granted) {
          setError(
            t(
              "voice.micPermission",
              "Permita o acesso ao microfone para conversar por voz.",
            ),
          );
          updatePhase("error");
          return;
        }
        await setAudioModeAsync({
          allowsRecording: true,
          playsInSilentMode: true,
          shouldRouteThroughEarpiece: false,
        });
        if (!cancelled) await startRecording();
      } catch (err) {
        if (!cancelled) {
          console.warn("Falha ao preparar áudio", err);
          setError(
            t("voice.micPrepareError", "Não foi possível preparar o microfone."),
          );
          updatePhase("error");
        }
      }
    })();

    return () => {
      cancelled = true;
      activeRef.current = false;
      ttsTokenRef.current += 1;
      if (speechTimerRef.current) {
        clearTimeout(speechTimerRef.current);
        speechTimerRef.current = null;
      }
      void Speech.stop();
      void stopRecorder();
      void setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
        shouldRouteThroughEarpiece: false,
      });
    };
  }, [visible, startRecording, stopRecorder, t, updatePhase]);

  useEffect(() => {
    if (!visible) return;
    const prefix = voiceLanguagePrefix(locale);
    void Speech.getAvailableVoicesAsync()
      .then((voices) => {
        const matching = voices.filter((voice) =>
          voice.language.toLowerCase().startsWith(prefix),
        );
        console.log(
          `[voz] vozes ${prefix}:`,
          matching.length,
          matching.map((voice) => voice.language).slice(0, 5),
        );
      })
      .catch(() => {
        console.log("[voz] não foi possível listar vozes");
      });
  }, [visible, locale]);

  useEffect(() => {
    if (!visible) return;
    const interval = setInterval(() => {
      if (
        !activeRef.current ||
        !recordingRef.current ||
        phaseRef.current !== "listening"
      ) {
        return;
      }
      let metering: number | undefined;
      try {
        metering = recorder.getStatus().metering;
      } catch {
        return;
      }
      if (typeof metering !== "number") return;
      const event = detectorRef.current.update(
        metering,
        Date.now(),
        "listening",
      );
      if (event?.type === "utterance-end") {
        void handleUtterance();
      }
    }, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [visible, recorder, handleUtterance]);

  useEffect(() => {
    const active = phase === "listening" || phase === "speaking";
    if (!active) {
      bars.forEach((bar) => {
        bar.stopAnimation();
        bar.setValue(0.3);
      });
      return;
    }
    const animations = bars.map((bar, index) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(bar, {
            toValue: 0.9 - (index % 3) * 0.16,
            duration: 260 + index * 70,
            useNativeDriver: true,
          }),
          Animated.timing(bar, {
            toValue: 0.25 + (index % 2) * 0.12,
            duration: 280 + index * 60,
            useNativeDriver: true,
          }),
        ]),
      ),
    );
    animations.forEach((animation) => animation.start());
    return () => animations.forEach((animation) => animation.stop());
  }, [bars, phase]);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={finish}
    >
      <View style={styles.screen}>
        <StatusBar style="light" />
        <View style={styles.header}>
          <View>
            <Text style={styles.kicker}>
              {t("voice.kicker", "SORA IA · VOZ")}
            </Text>
            <Text style={styles.title}>
              {t("voice.title", "Conversa por voz")}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={finish}
            style={styles.endButton}
          >
            <Text style={styles.endButtonText}>
              {t("voice.end", "Encerrar")}
            </Text>
          </Pressable>
        </View>

        <View style={styles.statusCard}>
          <View style={styles.waveRow}>
            {bars.map((bar, index) => (
              <Animated.View
                key={index}
                style={[styles.waveBar, { transform: [{ scaleY: bar }] }]}
              />
            ))}
          </View>
          <View style={styles.statusRow}>
            {phase === "thinking" ? (
              <ActivityIndicator color={colors.primarySoft} size="small" />
            ) : null}
            <Text style={styles.status}>
              {t(PHASE_LABEL[phase].key, PHASE_LABEL[phase].fallback)}
            </Text>
          </View>
          <Text style={styles.hint}>
            {t(PHASE_HINT[phase].key, PHASE_HINT[phase].fallback)}
          </Text>
          {phase === "speaking" ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => void interruptSpeech()}
              style={styles.interruptButton}
            >
              <Text style={styles.interruptButtonText}>
                {t("voice.interrupt", "Interromper e falar")}
              </Text>
            </Pressable>
          ) : null}
        </View>

        <ScrollView
          ref={scrollRef}
          style={styles.transcript}
          contentContainerStyle={styles.transcriptContent}
          onContentSizeChange={() =>
            scrollRef.current?.scrollToEnd({ animated: true })
          }
        >
          {messages.length === 0 ? (
            <Text style={styles.empty}>
              {t(
                "voice.empty",
                "Fale naturalmente. Quando você fizer uma pausa, a SORA IA responde e continua ouvindo.",
              )}
            </Text>
          ) : (
            messages.map((message) => (
              <View
                key={message.id}
                style={[
                  styles.bubble,
                  message.role === "user"
                    ? styles.userBubble
                    : styles.assistantBubble,
                ]}
              >
                <Text
                  style={[
                    styles.bubbleText,
                    message.role === "user"
                      ? styles.userBubbleText
                      : styles.assistantBubbleText,
                  ]}
                >
                  {message.text}
                </Text>
              </View>
            ))
          )}

          {drafts.length > 0 ? (
            <View style={styles.draftCard}>
              <Text style={styles.draftTitle}>
                {t("voice.pendingAction", "Ação pendente")}
              </Text>
              {drafts.map((draft) => (
                <View key={draft.id} style={styles.draftItem}>
                  <Text style={styles.draftSummary}>{draft.summary}</Text>
                  <Pressable
                    accessibilityRole="button"
                    disabled={savingDraft !== null}
                    onPress={() => void confirmPendingDraft(draft)}
                    style={[
                      styles.confirmButton,
                      savingDraft !== null && styles.disabled,
                    ]}
                  >
                    <Text style={styles.confirmButtonText}>
                      {savingDraft === draft.id
                        ? t("voice.confirming", "Confirmando…")
                        : t("common.confirm", "Confirmar")}
                    </Text>
                  </Pressable>
                </View>
              ))}
              <Text style={styles.draftHint}>
                {t(
                  "voice.draftHint",
                  "Você também pode dizer “confirma” quando houver uma única ação.",
                )}
              </Text>
            </View>
          ) : null}

          {confirmation ? (
            <View style={styles.confirmedCard}>
              <Text style={styles.confirmedText}>{confirmation.message}</Text>
            </View>
          ) : null}

          {error ? (
            <View style={styles.errorCard}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}
        </ScrollView>

        <Text style={styles.footer}>
          {t(
            "voice.footer",
            "Ao encerrar, a transcrição desta conversa aparece no chat de texto.",
          )}
        </Text>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#0b1220",
    paddingHorizontal: 18,
    paddingTop: 54,
    paddingBottom: 24,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 18,
  },
  kicker: {
    color: "#818cf8",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.4,
  },
  title: {
    color: "#f8fafc",
    fontSize: 24,
    fontWeight: "700",
    letterSpacing: -0.5,
    marginTop: 4,
  },
  endButton: {
    backgroundColor: "#7f1d1d",
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  endButtonText: {
    color: "#fee2e2",
    fontSize: 12,
    fontWeight: "700",
  },
  statusCard: {
    backgroundColor: "#111c33",
    borderColor: "#1e2d4a",
    borderWidth: 1,
    borderRadius: 20,
    paddingVertical: 22,
    paddingHorizontal: 18,
    alignItems: "center",
    marginBottom: 14,
  },
  waveRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 52,
    marginBottom: 14,
  },
  waveBar: {
    width: 6,
    height: 44,
    borderRadius: 999,
    backgroundColor: "#818cf8",
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  status: {
    color: "#f8fafc",
    fontSize: 15,
    fontWeight: "700",
  },
  hint: {
    color: "#94a3b8",
    fontSize: 12,
    lineHeight: 18,
    marginTop: 6,
    textAlign: "center",
  },
  transcript: {
    flex: 1,
  },
  transcriptContent: {
    gap: 10,
    paddingBottom: 18,
  },
  empty: {
    color: "#94a3b8",
    fontSize: 13,
    lineHeight: 20,
    textAlign: "center",
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  bubble: {
    maxWidth: "88%",
    borderRadius: 16,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  userBubble: {
    alignSelf: "flex-end",
    backgroundColor: colors.primary,
    borderBottomRightRadius: 4,
  },
  assistantBubble: {
    alignSelf: "flex-start",
    backgroundColor: "#1e293b",
    borderBottomLeftRadius: 4,
  },
  bubbleText: {
    fontSize: 13,
    lineHeight: 19,
  },
  userBubbleText: {
    color: "#ffffff",
  },
  assistantBubbleText: {
    color: "#e2e8f0",
  },
  draftCard: {
    backgroundColor: "#1e1b4b",
    borderColor: "#4338ca",
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    gap: 10,
  },
  draftTitle: {
    color: "#c7d2fe",
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  draftItem: {
    gap: 8,
  },
  draftSummary: {
    color: "#e0e7ff",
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
  draftHint: {
    color: "#a5b4fc",
    fontSize: 11,
    lineHeight: 16,
  },
  confirmedCard: {
    backgroundColor: "#052e1a",
    borderColor: "#166534",
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
  },
  confirmedText: {
    color: "#bbf7d0",
    fontSize: 13,
    lineHeight: 19,
  },
  errorCard: {
    backgroundColor: "#450a0a",
    borderColor: "#991b1b",
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
  },
  errorText: {
    color: "#fecaca",
    fontSize: 12,
    lineHeight: 18,
  },
  footer: {
    color: "#64748b",
    fontSize: 11,
    lineHeight: 16,
    textAlign: "center",
    marginTop: 8,
  },
  interruptButton: {
    marginTop: 12,
    borderColor: "#818cf8",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 9,
    backgroundColor: "#1e1b4b",
  },
  interruptButtonText: {
    color: "#c7d2fe",
    fontSize: 12,
    fontWeight: "700",
  },
  disabled: {
    opacity: 0.55,
  },
});

/** Regras de voz compartilhadas entre a tela de comando e os testes. */

export const VOICE_SPEECH_THRESHOLD_DB = -40;
export const VOICE_SILENCE_THRESHOLD_DB = -48;
export const VOICE_SILENCE_MS = 900;
export const VOICE_MIN_SPEECH_MS = 350;
export const VOICE_BARGE_IN_THRESHOLD_DB = -18;
export const VOICE_BARGE_IN_MS = 450;

export type VoicePhase = "starting" | "listening" | "thinking" | "speaking" | "error";

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
};

export type VoiceActivityEvent =
  | { type: "speech-start" }
  | { type: "utterance-end"; durationMs: number }
  | { type: "barge-in" };

/** Detecta fala, fim de fala e interrupção usando o metering do microfone. */
export class VoiceActivityDetector {
  private speechStartedAt: number | null = null;
  private lastSpeechAt: number | null = null;
  private bargeStartedAt: number | null = null;

  reset(): void {
    this.speechStartedAt = null;
    this.lastSpeechAt = null;
    this.bargeStartedAt = null;
  }

  update(
    level: number,
    now: number,
    phase: "listening" | "speaking" | "idle",
  ): VoiceActivityEvent | null {
    if (!Number.isFinite(level)) return null;

    if (phase === "speaking") {
      this.speechStartedAt = null;
      this.lastSpeechAt = null;
      if (level >= VOICE_BARGE_IN_THRESHOLD_DB) {
        if (this.bargeStartedAt === null) {
          this.bargeStartedAt = now;
          return null;
        }
        if (now - this.bargeStartedAt >= VOICE_BARGE_IN_MS) {
          this.reset();
          return { type: "barge-in" };
        }
      } else {
        this.bargeStartedAt = null;
      }
      return null;
    }

    if (phase !== "listening") {
      this.reset();
      return null;
    }

    this.bargeStartedAt = null;
    if (level >= VOICE_SPEECH_THRESHOLD_DB) {
      if (this.speechStartedAt === null) {
        this.speechStartedAt = now;
        this.lastSpeechAt = now;
        return { type: "speech-start" };
      }
      this.lastSpeechAt = now;
      return null;
    }

    if (this.speechStartedAt === null) return null;
    if (level >= VOICE_SILENCE_THRESHOLD_DB) {
      this.lastSpeechAt = now;
      return null;
    }
    const last = this.lastSpeechAt ?? now;
    if (now - last < VOICE_SILENCE_MS) return null;

    const durationMs = last - this.speechStartedAt;
    this.reset();
    if (durationMs < VOICE_MIN_SPEECH_MS) return null;
    return { type: "utterance-end", durationMs };
  }
}

/** Remove markdown, URLs e emojis para a leitura em voz não ficar estranha. */
export function cleanTextForSpeech(text: string): string {
  const cleaned = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]+\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " link ")
    .replace(/\bR\$\s*/g, "reais ")
    .replace(/\*\*|__/g, "")
    .replace(/[*_#>~]/g, "")
    .replace(/^\s*[-•]\s*/gm, "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || "Não consegui gerar uma resposta falada.";
}

/** Reconhece uma confirmação curta dita em voz alta. */
export function isVoiceConfirmation(text: string): boolean {
  const normalized = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) return false;
  if (/\b(nao|cancela|deixa|espera)\b/.test(normalized)) return false;
  return /^(sim|isso|confirma|confirmo|confirmar|pode confirmar|manda|pode|ok|claro)\b/.test(
    normalized,
  );
}

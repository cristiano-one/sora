import { describe, expect, it } from "vitest";

import {
  cleanTextForSpeech,
  isVoiceConfirmation,
  VOICE_BARGE_IN_MS,
  VOICE_MIN_SPEECH_MS,
  VOICE_SILENCE_MS,
  VoiceActivityDetector,
} from "../src/voice";

describe("VoiceActivityDetector", () => {
  it("detecta o início da fala e o fim pelo silêncio", () => {
    const detector = new VoiceActivityDetector();

    expect(detector.update(-60, 0, "listening")).toBeNull();
    expect(detector.update(-20, 100, "listening")).toEqual({
      type: "speech-start",
    });
    expect(detector.update(-20, 600, "listening")).toBeNull();
    expect(detector.update(-60, 700, "listening")).toBeNull();

    const event = detector.update(
      -60,
      700 + VOICE_SILENCE_MS,
      "listening",
    );
    expect(event).toEqual({ type: "utterance-end", durationMs: 500 });
  });

  it("ignora ruídos mais curtos que o mínimo de fala", () => {
    const detector = new VoiceActivityDetector();

    detector.update(-20, 100, "listening");
    detector.update(-60, 150, "listening");
    const event = detector.update(
      -60,
      150 + VOICE_SILENCE_MS,
      "listening",
    );

    expect(event).toBeNull();
    expect(VOICE_MIN_SPEECH_MS).toBeGreaterThan(50);
  });

  it("detecta interrupção enquanto a IA fala", () => {
    const detector = new VoiceActivityDetector();

    expect(detector.update(-10, 0, "speaking")).toBeNull();
    expect(detector.update(-10, VOICE_BARGE_IN_MS - 1, "speaking")).toBeNull();
    expect(
      detector.update(-10, VOICE_BARGE_IN_MS, "speaking"),
    ).toEqual({ type: "barge-in" });
  });

  it("não interrompe com ruído baixo durante a fala", () => {
    const detector = new VoiceActivityDetector();

    expect(detector.update(-40, 0, "speaking")).toBeNull();
    expect(detector.update(-40, 1000, "speaking")).toBeNull();
  });
});

describe("cleanTextForSpeech", () => {
  it("remove markdown, links e emojis", () => {
    const text = `
**Pronto!** 😊
- Agende em https://sora.test/a
- Valor R$ 120,00`;
    expect(cleanTextForSpeech(text)).toBe(
      "Pronto! Agende em link Valor reais 120,00",
    );
  });

  it("mantém uma resposta de fallback quando o texto fica vazio", () => {
    expect(cleanTextForSpeech("***")).toBe(
      "Não consegui gerar uma resposta falada.",
    );
  });
});

describe("isVoiceConfirmation", () => {
  it("aceita confirmações curtas", () => {
    expect(isVoiceConfirmation("Sim, pode confirmar")).toBe(true);
    expect(isVoiceConfirmation("Confirma")).toBe(true);
    expect(isVoiceConfirmation("Isso")).toBe(true);
  });

  it("não confirma quando a pessoa nega ou pede para esperar", () => {
    expect(isVoiceConfirmation("Não, cancela")).toBe(false);
    expect(isVoiceConfirmation("Espera")).toBe(false);
    expect(isVoiceConfirmation("Quero ver os horários")).toBe(false);
  });
});

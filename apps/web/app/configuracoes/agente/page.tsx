"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import { useI18n } from "@/components/i18n-provider";
import { InfoHint } from "@/components/info-hint";
import { useSettings } from "@/components/settings/settings-context";
import {
  ApiError,
  getAiModels,
  testAiProvider,
  type AiProviderTestResult,
  type TenantSettingsUpdate,
} from "@/lib/api";

export default function AgentSettingsPage() {
  const { settings, saving, error, notice, save, me } = useSettings();
  const { t } = useI18n();
  const tRef = useRef(t);
  const [agentName, setAgentName] = useState("Sora");
  const [agentTone, setAgentTone] = useState("acolhedor");
  const [agentWelcome, setAgentWelcome] = useState("");
  const [agentKnowledge, setAgentKnowledge] = useState("");
  const [agentCancellation, setAgentCancellation] = useState("");
  const [agentAddress, setAgentAddress] = useState("");
  const [agentUpsell, setAgentUpsell] = useState("");
  const [aiProvider, setAiProvider] = useState<"mock" | "groq">("mock");
  const [aiModel, setAiModel] = useState("openai/gpt-oss-120b");
  const [aiFallbackModel, setAiFallbackModel] = useState("");
  const [aiTranscriptionModel, setAiTranscriptionModel] = useState(
    "whisper-large-v3-turbo",
  );
  const [aiKey, setAiKey] = useState("");
  const [clearKey, setClearKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<AiProviderTestResult | null>(
    null,
  );
  const [testError, setTestError] = useState<string | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [transcriptionModels, setTranscriptionModels] = useState<string[]>([]);
  const [modelsBusy, setModelsBusy] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const isOwner = me?.role === "OWNER";

  useEffect(() => {
    tRef.current = t;
  }, [t]);

  useEffect(() => {
    if (!settings) return;
    setAgentName(settings.agent_name);
    setAgentTone(settings.agent_tone);
    setAgentWelcome(settings.agent_welcome_message ?? "");
    setAgentKnowledge(settings.agent_knowledge ?? "");
    setAgentCancellation(settings.agent_cancellation_policy ?? "");
    setAgentAddress(settings.agent_address_info ?? "");
    setAgentUpsell(settings.agent_upsell ?? "");
    setAiProvider(settings.ai_provider);
    setAiModel(settings.ai_model);
    setAiFallbackModel(settings.ai_fallback_model ?? "");
    setAiTranscriptionModel(settings.ai_transcription_model);
    setAiKey("");
    setClearKey(false);
    setTestResult(null);
    setTestError(null);
  }, [settings]);

  const loadModels = useCallback(async () => {
    if (
      !settings ||
      settings.ai_provider !== "groq" ||
      !settings.ai_key_configured
    ) {
      setModels([]);
      return;
    }
    setModelsBusy(true);
    setModelsError(null);
    try {
      const result = await getAiModels();
      setModels(result.models);
      setTranscriptionModels(result.transcription_models);
    } catch (err) {
      setModels([]);
      setTranscriptionModels([]);
      setModelsError(
        err instanceof ApiError
          ? err.message
          : tRef.current("agent.modelsLoadError"),
      );
    } finally {
      setModelsBusy(false);
    }
  }, [settings]);

  useEffect(() => {
    setModels([]);
    setTranscriptionModels([]);
    setModelsError(null);
    if (
      settings?.ai_provider === "groq" &&
      settings.ai_key_configured
    ) {
      void loadModels();
    }
  }, [settings, loadModels]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const changes: TenantSettingsUpdate = {
      agent_name: agentName.trim(),
      agent_tone: agentTone,
      agent_welcome_message: agentWelcome.trim() || null,
      agent_knowledge: agentKnowledge.trim() || null,
      agent_cancellation_policy: agentCancellation.trim() || null,
      agent_address_info: agentAddress.trim() || null,
      agent_upsell: agentUpsell.trim() || null,
    };
    if (isOwner) {
      changes.ai_model = aiModel.trim();
      changes.ai_fallback_model = aiFallbackModel.trim() || null;
      changes.ai_transcription_model = aiTranscriptionModel.trim();
      if (clearKey) {
        changes.ai_provider = "mock";
        changes.clear_ai_api_key = true;
      } else {
        changes.ai_provider = aiProvider;
        if (aiKey.trim()) changes.ai_api_key = aiKey.trim();
      }
    }
    const saved = await save(changes);
    if (saved) {
      setAiKey("");
      setClearKey(false);
    }
  }

  async function handleTestProvider() {
    setTesting(true);
    setTestResult(null);
    setTestError(null);
    try {
      setTestResult(await testAiProvider());
    } catch (err) {
      setTestError(
        err instanceof ApiError ? err.message : t("agent.testError"),
      );
    } finally {
      setTesting(false);
    }
  }

  if (!settings) {
    return (
      <div className="page">
        <p className={error ? "error" : "table-empty"}>
          {error ?? t("settings.loading")}
        </p>
      </div>
    );
  }

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>{t("agent.title")}</h1>
          <p>{t("agent.subtitle")}</p>
        </div>
      </header>

      {error ? <p className="error">{error}</p> : null}
      {notice ? <p className="public-notice">{notice}</p> : null}

      <section className="panel">
        <form onSubmit={handleSubmit}>
          <div className="panel-title">
            <div>
              <h2>{t("agent.providerTitle")}</h2>
              <span className="muted-small">
                {t("agent.providerSubtitle")}
              </span>
            </div>
            <span
              className={`pill ${
                aiProvider === "groq" ? "pill-active" : "pill-muted"
              }`}
            >
              {aiProvider === "groq"
                ? t("agent.providerPillGroq")
                : t("agent.providerPillDeterministic")}
            </span>
          </div>

          {!isOwner ? (
            <p className="muted-small">{t("agent.ownerOnlyProvider")}</p>
          ) : null}

          <div className="form-grid">
            <div className="field">
              <div className="field-label-row">
                <label htmlFor="ai-provider">{t("agent.providerLabel")}</label>
                <InfoHint
                  text={t("agent.providerHint")}
                  label={t("agent.providerHelpLabel")}
                />
              </div>
              <select
                id="ai-provider"
                value={aiProvider}
                onChange={(event) =>
                  setAiProvider(event.target.value as "mock" | "groq")
                }
                disabled={!isOwner}
              >
                <option value="mock">
                  {t("agent.providerOptionDeterministic")}
                </option>
                <option value="groq">
                  {t("agent.providerOptionGroq")}
                </option>
              </select>
            </div>
            <div className="field">
              <div className="field-label-row">
                <label htmlFor="ai-model">{t("agent.modelLabel")}</label>
                <InfoHint
                  text={t("agent.modelHint")}
                  label={t("agent.modelHelpLabel")}
                />
              </div>
              <input
                id="ai-model"
                value={aiModel}
                onChange={(event) => setAiModel(event.target.value)}
                placeholder="openai/gpt-oss-120b"
                maxLength={100}
                disabled={!isOwner || aiProvider === "mock"}
                list="ai-model-options"
              />
              <datalist id="ai-model-options">
                {models.map((model) => (
                  <option key={model} value={model} />
                ))}
              </datalist>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  marginTop: 6,
                  flexWrap: "wrap",
                }}
              >
                <button
                  className="button button-ghost button-small"
                  type="button"
                  onClick={() => void loadModels()}
                  disabled={
                    modelsBusy ||
                    aiProvider === "mock" ||
                    !settings.ai_key_configured
                  }
                >
                  {modelsBusy
                    ? t("common.loading")
                    : t("agent.refreshModels")}
                </button>
                {models.length > 0 || transcriptionModels.length > 0 ? (
                  <span className="muted-small">
                    {t("agent.modelsCount", {
                      chat: models.length,
                      voice: transcriptionModels.length,
                    })}
                  </span>
                ) : null}
              </div>
              {modelsError ? (
                <p className="error">{modelsError}</p>
              ) : null}
              {models.length > 0 &&
              aiModel.trim() &&
              !models.includes(aiModel.trim()) ? (
                <p className="public-notice">{t("agent.modelMissing")}</p>
              ) : null}
              <span className="muted-small">{t("agent.modelTip")}</span>
            </div>
            <div className="field">
              <label htmlFor="ai-fallback-model">
                {t("agent.fallbackLabel")}
              </label>
              <input
                id="ai-fallback-model"
                value={aiFallbackModel}
                onChange={(event) =>
                  setAiFallbackModel(event.target.value)
                }
                placeholder={t("agent.fallbackPlaceholder")}
                maxLength={100}
                disabled={!isOwner || aiProvider === "mock"}
                list="ai-fallback-model-options"
              />
              <datalist id="ai-fallback-model-options">
                {models.map((model) => (
                  <option key={model} value={model} />
                ))}
              </datalist>
              <span className="muted-small">{t("agent.fallbackHint")}</span>
            </div>
          </div>

          <div className="field">
            <label htmlFor="ai-transcription-model">
              {t("agent.transcriptionLabel")}
            </label>
            <input
              id="ai-transcription-model"
              value={aiTranscriptionModel}
              onChange={(event) =>
                setAiTranscriptionModel(event.target.value)
              }
              placeholder="whisper-large-v3-turbo"
              maxLength={100}
              disabled={!isOwner || aiProvider === "mock"}
              list="ai-transcription-model-options"
            />
            <datalist id="ai-transcription-model-options">
              {transcriptionModels.map((model) => (
                <option key={model} value={model} />
              ))}
            </datalist>
            <span className="muted-small">
              {t("agent.transcriptionHint")}
            </span>
            {transcriptionModels.length > 0 &&
            aiTranscriptionModel.trim() &&
            !transcriptionModels.includes(aiTranscriptionModel.trim()) ? (
              <p className="public-notice">
                {t("agent.transcriptionMissing")}
              </p>
            ) : null}
          </div>

          {aiProvider === "groq" ? (
            <>
              <div className="field">
                <div className="field-label-row">
                  <label htmlFor="ai-key">{t("agent.keyLabel")}</label>
                  <InfoHint
                    text={t("agent.keyHint")}
                    label={t("agent.keyHelpLabel")}
                  />
                </div>
                <input
                  id="ai-key"
                  type="password"
                  value={aiKey}
                  onChange={(event) => setAiKey(event.target.value)}
                  placeholder={
                    settings.ai_key_configured
                      ? t("agent.keyPlaceholderSaved")
                      : "gsk_..."
                  }
                  maxLength={300}
                  autoComplete="new-password"
                  disabled={!isOwner}
                />
                <span className="muted-small">{t("agent.keyNote")}</span>
              </div>
              <div className="whatsapp-actions">
                <button
                  className="button"
                  type="button"
                  onClick={handleTestProvider}
                  disabled={
                    testing || !isOwner || !settings.ai_key_configured
                  }
                >
                  {testing
                    ? t("agent.testing")
                    : t("agent.testConnection")}
                </button>
                {settings.ai_key_configured ? (
                  <label className="checkbox-line">
                    <input
                      type="checkbox"
                      checked={clearKey}
                      onChange={(event) => {
                        setClearKey(event.target.checked);
                        if (event.target.checked) setAiProvider("mock");
                      }}
                      disabled={!isOwner}
                    />
                    {t("agent.removeSavedKey")}
                  </label>
                ) : null}
              </div>
              {!settings.ai_key_configured ? (
                <p className="muted-small">{t("agent.saveKeyBeforeTest")}</p>
              ) : null}
              {testResult ? (
                <p className="public-notice">
                  {t("agent.testSuccess", {
                    model: testResult.model,
                    latency: testResult.latency_ms,
                    reply: testResult.reply,
                  })}
                </p>
              ) : null}
              {testError ? <p className="error">{testError}</p> : null}
            </>
          ) : (
            <>
              <p className="muted-small">{t("agent.noCostNote")}</p>
              {settings.ai_key_configured ? (
                <label className="checkbox-line">
                  <input
                    type="checkbox"
                    checked={clearKey}
                    onChange={(event) => setClearKey(event.target.checked)}
                    disabled={!isOwner}
                  />
                  {t("agent.removeGroqKey")}
                </label>
              ) : null}
            </>
          )}

          <hr className="settings-divider" />

          <div className="panel-title">
            <div>
              <h2>{t("agent.personaTitle")}</h2>
              <span className="muted-small">
                {t("agent.personaSubtitle")}
              </span>
            </div>
          </div>

          <div className="form-grid">
            <div className="field">
              <label htmlFor="agent-name">{t("agent.nameLabel")}</label>
              <input
                id="agent-name"
                value={agentName}
                onChange={(event) => setAgentName(event.target.value)}
                maxLength={100}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="agent-tone">{t("agent.toneLabel")}</label>
              <select
                id="agent-tone"
                value={agentTone}
                onChange={(event) => setAgentTone(event.target.value)}
              >
                <option value="acolhedor">{t("agent.toneWarm")}</option>
                <option value="formal">{t("agent.toneFormal")}</option>
                <option value="descontraido">{t("agent.toneCasual")}</option>
                <option value="direto">{t("agent.toneDirect")}</option>
              </select>
            </div>
          </div>

          <div className="field">
            <label htmlFor="agent-welcome">{t("agent.welcomeLabel")}</label>
            <textarea
              id="agent-welcome"
              value={agentWelcome}
              onChange={(event) => setAgentWelcome(event.target.value)}
              rows={3}
              maxLength={3000}
              placeholder={t("agent.welcomePlaceholder")}
            />
          </div>
          <div className="field">
            <label htmlFor="agent-knowledge">
              {t("agent.knowledgeLabel")}
            </label>
            <textarea
              id="agent-knowledge"
              value={agentKnowledge}
              onChange={(event) => setAgentKnowledge(event.target.value)}
              rows={4}
              maxLength={5000}
              placeholder={t("agent.knowledgePlaceholder")}
            />
          </div>
          <div className="field">
            <label htmlFor="agent-cancellation">
              {t("agent.cancellationLabel")}
            </label>
            <textarea
              id="agent-cancellation"
              value={agentCancellation}
              onChange={(event) => setAgentCancellation(event.target.value)}
              rows={3}
              maxLength={3000}
            />
          </div>
          <div className="field">
            <label htmlFor="agent-address">{t("agent.addressLabel")}</label>
            <textarea
              id="agent-address"
              value={agentAddress}
              onChange={(event) => setAgentAddress(event.target.value)}
              rows={3}
              maxLength={3000}
            />
          </div>
          <div className="field">
            <label htmlFor="agent-upsell">{t("agent.upsellLabel")}</label>
            <textarea
              id="agent-upsell"
              value={agentUpsell}
              onChange={(event) => setAgentUpsell(event.target.value)}
              rows={2}
              maxLength={1000}
              placeholder={t("agent.upsellPlaceholder")}
            />
          </div>

          <button className="button" type="submit" disabled={saving}>
            {saving ? t("common.saving") : t("agent.save")}
          </button>
        </form>
      </section>
    </div>
  );
}

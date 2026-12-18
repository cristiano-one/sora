import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";

import {
  getAutomationRules,
  getAutomationRuns,
  runAutomations,
  updateAutomationRule,
  type AutomationRule,
  type AutomationRun,
  type AutomationRunSummary,
} from "../api";
import {
  automationRunStatusLabel,
  automationRunStatusTone,
  automationRunSummaryLabel,
  automationTriggerLabel,
  formatDelayMinutes,
} from "../automations";
import { friendlyApiError } from "../errors";
import { formatIsoDate, formatTime } from "../format";
import { useI18n } from "../I18nProvider";
import { interpolate } from "../i18n";
import { useTheme } from "../ThemeProvider";

export function AutomationsScreen() {
  const { colors, ui } = useTheme();
  const { t, locale } = useI18n();
  const [rules, setRules] = useState<AutomationRule[]>([]);
  const [runs, setRuns] = useState<AutomationRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyRuleId, setBusyRuleId] = useState<string | null>(null);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [templateDraft, setTemplateDraft] = useState("");
  const [running, setRunning] = useState(false);
  const [summary, setSummary] = useState<AutomationRunSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const ruleNames = useMemo(
    () => new Map(rules.map((rule) => [rule.id, rule.name])),
    [rules],
  );

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      const [ruleData, runData] = await Promise.all([
        getAutomationRules(),
        getAutomationRuns(),
      ]);
      setRules(ruleData);
      setRuns(runData);
      setError(null);
    } catch (err) {
      setError(
        friendlyApiError(
          err,
          t("automations.loadError", "Falha ao carregar automações."),
          {
            403: t(
              "automations.restricted",
              "As automações são restritas a gestores (OWNER/ADMIN).",
            ),
          },
        ),
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [t]);

  useEffect(() => {
    // Carga inicial das réguas e execuções.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function toggleRule(rule: AutomationRule) {
    setBusyRuleId(rule.id);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateAutomationRule(rule.id, {
        is_active: !rule.is_active,
      });
      setRules((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      setNotice(
        updated.is_active
          ? t("automations.ruleActivated", "Régua ativada.")
          : t("automations.ruleDeactivated", "Régua desativada."),
      );
    } catch (err) {
      setError(
        friendlyApiError(
          err,
          t("automations.updateError", "Não foi possível atualizar a régua."),
        ),
      );
    } finally {
      setBusyRuleId(null);
    }
  }

  function startEditing(rule: AutomationRule) {
    setEditingRuleId(rule.id);
    setTemplateDraft(rule.template);
    setError(null);
    setNotice(null);
  }

  async function saveTemplate(rule: AutomationRule) {
    if (!templateDraft.trim()) {
      setError(
        t("automations.templateRequired", "O template não pode ficar vazio."),
      );
      return;
    }
    setBusyRuleId(rule.id);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateAutomationRule(rule.id, {
        template: templateDraft.trim(),
      });
      setRules((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      setEditingRuleId(null);
      setTemplateDraft("");
      setNotice(t("automations.templateUpdated", "Template atualizado."));
    } catch (err) {
      setError(
        friendlyApiError(
          err,
          t(
            "automations.saveTemplateError",
            "Não foi possível salvar o template.",
          ),
        ),
      );
    } finally {
      setBusyRuleId(null);
    }
  }

  async function handleRunNow() {
    setRunning(true);
    setError(null);
    setNotice(null);
    try {
      const result = await runAutomations();
      setSummary(result);
      setNotice(
        t("automations.runDone", "Réguas vencidas executadas agora."),
      );
      const runData = await getAutomationRuns();
      setRuns(runData);
    } catch (err) {
      setError(
        friendlyApiError(
          err,
          t(
            "automations.runError",
            "Não foi possível executar as automações.",
          ),
        ),
      );
    } finally {
      setRunning(false);
    }
  }

  return (
    <ScrollView
      style={ui.screen}
      contentContainerStyle={ui.scroll}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => load(true)}
          tintColor={colors.primaryText}
        />
      }
    >
      <View style={ui.header}>
        <View style={{ flex: 1 }}>
          <Text style={ui.title}>{t("automations.title", "Automações")}</Text>
          <Text style={ui.subtitle}>
            {t(
              "automations.subtitle",
              "Réguas de WhatsApp, templates e histórico de execuções.",
            )}
          </Text>
        </View>
      </View>

      <Pressable
        disabled={running}
        onPress={() => void handleRunNow()}
        style={[ui.button, running ? ui.buttonDisabled : null]}
      >
        <Text style={ui.buttonText}>
          {running
            ? t("automations.running", "Executando…")
            : t("automations.runNow", "Executar agora")}
        </Text>
      </Pressable>

      {summary ? (
        <Text
          style={{
            color: colors.muted,
            fontSize: 11,
            marginTop: 8,
            marginBottom: 4,
          }}
        >
          {automationRunSummaryLabel(summary, locale)}
        </Text>
      ) : null}
      {error ? <Text style={ui.error}>{error}</Text> : null}
      {notice ? (
        <Text
          style={{
            color: colors.success,
            fontSize: 12,
            marginTop: 10,
            marginBottom: 4,
          }}
        >
          {notice}
        </Text>
      ) : null}

      {loading ? (
        <ActivityIndicator
          style={{ marginVertical: 24 }}
          color={colors.primaryText}
        />
      ) : (
        <>
          <Text style={[ui.sectionTitle, { marginTop: 14 }]}>
            {t("automations.rulesTitle", "Réguas")}
          </Text>
          {rules.length === 0 ? (
            <Text style={[ui.empty, { marginBottom: 16 }]}>
              {t("automations.noRules", "Nenhuma régua configurada.")}
            </Text>
          ) : (
            rules.map((rule) => {
              const busy = busyRuleId === rule.id;
              const editing = editingRuleId === rule.id;
              return (
                <View key={rule.id} style={ui.card}>
                  <View style={ui.spaceBetween}>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={{
                          color: colors.text,
                          fontSize: 14,
                          fontWeight: "700",
                        }}
                      >
                        {rule.name}
                      </Text>
                      <Text
                        style={{ color: colors.muted, fontSize: 11, marginTop: 2 }}
                      >
                        {automationTriggerLabel(rule.trigger, locale)} ·{" "}
                        {formatDelayMinutes(rule.delay_minutes, locale)}
                      </Text>
                    </View>
                    <Text
                      style={{
                        backgroundColor: rule.is_active
                          ? colors.successSoft
                          : colors.neutralSoft,
                        color: rule.is_active ? colors.success : colors.muted,
                        borderRadius: 999,
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                        fontSize: 9,
                        fontWeight: "700",
                      }}
                    >
                      {rule.is_active
                        ? t("automations.ruleActive", "Ativa")
                        : t("automations.ruleInactive", "Inativa")}
                    </Text>
                  </View>

                  {editing ? (
                    <>
                      <Text style={[ui.label, { marginTop: 12 }]}>
                        {t(
                          "automations.templateLabel",
                          "Template da mensagem",
                        )}
                      </Text>
                      <TextInput
                        style={[
                          ui.input,
                          { minHeight: 110, textAlignVertical: "top" },
                        ]}
                        value={templateDraft}
                        onChangeText={setTemplateDraft}
                        multiline
                        maxLength={4000}
                        placeholder={t(
                          "automations.templatePlaceholder",
                          "Mensagem com variáveis, ex.: {{client_name}}",
                        )}
                        placeholderTextColor={colors.placeholder}
                      />
                      <View style={{ flexDirection: "row", gap: 8 }}>
                        <Pressable
                          disabled={busy}
                          onPress={() => void saveTemplate(rule)}
                          style={[
                            ui.button,
                            { flex: 1 },
                            busy ? ui.buttonDisabled : null,
                          ]}
                        >
                          <Text style={ui.buttonText}>
                            {busy
                              ? t("common.saving", "Salvando…")
                              : t("common.save", "Salvar")}
                          </Text>
                        </Pressable>
                        <Pressable
                          disabled={busy}
                          onPress={() => {
                            setEditingRuleId(null);
                            setTemplateDraft("");
                          }}
                          style={[ui.buttonGhost, { flex: 1 }]}
                        >
                          <Text style={ui.buttonGhostText}>
                            {t("common.cancel", "Cancelar")}
                          </Text>
                        </Pressable>
                      </View>
                    </>
                  ) : (
                    <>
                      <Text
                        style={{
                          color: colors.text,
                          fontSize: 12,
                          lineHeight: 18,
                          marginTop: 10,
                        }}
                      >
                        {rule.template}
                      </Text>
                      <View
                        style={{
                          flexDirection: "row",
                          flexWrap: "wrap",
                          gap: 8,
                          marginTop: 12,
                        }}
                      >
                        <Pressable
                          disabled={busy}
                          onPress={() => void toggleRule(rule)}
                          style={[
                            ui.buttonGhost,
                            busy ? ui.buttonDisabled : null,
                          ]}
                        >
                          <Text style={ui.buttonGhostText}>
                            {busy
                              ? t("common.wait", "Aguarde…")
                              : rule.is_active
                                ? t("automations.deactivate", "Desativar")
                                : t("automations.activate", "Ativar")}
                          </Text>
                        </Pressable>
                        <Pressable
                          disabled={busy}
                          onPress={() => startEditing(rule)}
                          style={[
                            ui.buttonGhost,
                            { borderColor: colors.primaryBorder },
                          ]}
                        >
                          <Text
                            style={[
                              ui.buttonGhostText,
                              { color: colors.primaryText },
                            ]}
                          >
                            {t("automations.editTemplate", "Editar template")}
                          </Text>
                        </Pressable>
                      </View>
                    </>
                  )}
                </View>
              );
            })
          )}

          <Text style={[ui.sectionTitle, { marginTop: 10 }]}>
            {t("automations.recentRuns", "Execuções recentes")}
          </Text>
          {runs.length === 0 ? (
            <Text style={ui.empty}>
              {t(
                "automations.noRuns",
                "Nenhuma execução registrada ainda.",
              )}
            </Text>
          ) : (
            runs.map((run) => {
              const tone = automationRunStatusTone(run.status, colors);
              return (
                <View key={run.id} style={ui.card}>
                  <View style={ui.spaceBetween}>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={{
                          color: colors.text,
                          fontSize: 12,
                          fontWeight: "700",
                        }}
                      >
                        {ruleNames.get(run.rule_id) ??
                          t("automations.ruleRemoved", "Régua removida")}
                      </Text>
                      <Text
                        style={{ color: colors.muted, fontSize: 10, marginTop: 2 }}
                      >
                        {interpolate(
                          t(
                            "automations.scheduledAt",
                            "Agendada {date} às {time}",
                          ),
                          {
                            date: formatIsoDate(run.scheduled_for),
                            time: formatTime(run.scheduled_for),
                          },
                        )}
                        {run.sent_at
                          ? ` · ${interpolate(
                              t(
                                "automations.sentAt",
                                "enviada {date} às {time}",
                              ),
                              {
                                date: formatIsoDate(run.sent_at),
                                time: formatTime(run.sent_at),
                              },
                            )}`
                          : ""}
                      </Text>
                    </View>
                    <Text
                      style={{
                        backgroundColor: tone.background,
                        color: tone.color,
                        borderRadius: 999,
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                        fontSize: 9,
                        fontWeight: "700",
                      }}
                    >
                      {automationRunStatusLabel(run.status, locale)}
                    </Text>
                  </View>
                  {run.error ? (
                    <Text
                      style={{
                        color: colors.danger,
                        fontSize: 11,
                        marginTop: 6,
                      }}
                    >
                      {run.error}
                    </Text>
                  ) : null}
                </View>
              );
            })
          )}
        </>
      )}
    </ScrollView>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { useI18n } from "@/components/i18n-provider";
import { InfoHint } from "@/components/info-hint";
import { useSettings } from "@/components/settings/settings-context";
import {
  ApiError,
  getAutomationRules,
  getAutomationRuns,
  runAutomations,
  updateAutomationRule,
  type AutomationRule,
  type AutomationRun,
  type AutomationTrigger,
} from "@/lib/api";
import { formatIsoDate, formatTime } from "@/lib/agenda";

const TRIGGER_LABEL_KEY: Record<AutomationTrigger, string> = {
  BOOKING_CONFIRMATION: "automations.trigger.BOOKING_CONFIRMATION",
  REMINDER_24H: "automations.trigger.REMINDER_24H",
  REMINDER_2H: "automations.trigger.REMINDER_2H",
  CHECKIN_REMINDER: "automations.trigger.CHECKIN_REMINDER",
  POST_SERVICE: "automations.trigger.POST_SERVICE",
  WINBACK_60D: "automations.trigger.WINBACK_60D",
  BIRTHDAY: "automations.trigger.BIRTHDAY",
};

const STATUS_LABEL_KEY: Record<AutomationRun["status"], string> = {
  PENDING: "automations.status.PENDING",
  SENT: "automations.status.SENT",
  SKIPPED: "automations.status.SKIPPED",
  FAILED: "automations.status.FAILED",
};

type RuleDraft = {
  template: string;
  is_active: boolean;
};

export default function AutomationSettingsPage() {
  const { settings, saving, error, notice, save, setError } = useSettings();
  const { t } = useI18n();
  const tRef = useRef(t);
  const [birthdayCredit, setBirthdayCredit] = useState("0.00");
  const [rules, setRules] = useState<AutomationRule[]>([]);
  const [drafts, setDrafts] = useState<Record<string, RuleDraft>>({});
  const [runs, setRuns] = useState<AutomationRun[]>([]);
  const [loadingRules, setLoadingRules] = useState(true);
  const [ruleBusy, setRuleBusy] = useState<string | null>(null);
  const [runBusy, setRunBusy] = useState(false);
  const [runNotice, setRunNotice] = useState<string | null>(null);

  useEffect(() => {
    tRef.current = t;
  }, [t]);

  useEffect(() => {
    if (settings) setBirthdayCredit(settings.birthday_credit_amount);
  }, [settings]);

  const loadAutomations = useCallback(async () => {
    setLoadingRules(true);
    try {
      const [ruleData, runData] = await Promise.all([
        getAutomationRules(),
        getAutomationRuns(),
      ]);
      setRules(ruleData);
      setRuns(runData);
      setDrafts(
        Object.fromEntries(
          ruleData.map((rule) => [
            rule.id,
            { template: rule.template, is_active: rule.is_active },
          ]),
        ),
      );
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : tRef.current("automations.loadError"),
      );
    } finally {
      setLoadingRules(false);
    }
  }, [setError]);

  useEffect(() => {
    void loadAutomations();
  }, [loadAutomations]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await save({ birthday_credit_amount: birthdayCredit });
  }

  async function handleSaveRule(rule: AutomationRule) {
    const draft = drafts[rule.id];
    if (!draft) return;
    setRuleBusy(rule.id);
    setRunNotice(null);
    setError(null);
    try {
      const updated = await updateAutomationRule(rule.id, {
        template: draft.template,
        is_active: draft.is_active,
      });
      setRules((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      setRunNotice(t("automations.ruleSaved", { name: updated.name }));
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : t("automations.saveRuleError"),
      );
    } finally {
      setRuleBusy(null);
    }
  }

  async function handleRun() {
    setRunBusy(true);
    setRunNotice(null);
    setError(null);
    try {
      const result = await runAutomations();
      await loadAutomations();
      setRunNotice(
        t("automations.runSummary", {
          processed: result.processed,
          sent: result.sent,
          failed: result.failed,
          skipped: result.skipped,
        }),
      );
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : t("automations.runError"),
      );
    } finally {
      setRunBusy(false);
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

  const ruleNames = new Map(rules.map((rule) => [rule.id, rule.name]));

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>{t("automations.title")}</h1>
          <p>{t("automations.subtitle")}</p>
        </div>
        <div className="page-actions">
          <button
            className="button button-ghost button-small"
            type="button"
            onClick={() => loadAutomations()}
          >
            {t("automations.refresh")}
          </button>
          <button
            className="button button-small"
            type="button"
            disabled={runBusy}
            onClick={handleRun}
          >
            {runBusy ? t("automations.running") : t("automations.runNow")}
          </button>
        </div>
      </header>

      {error ? <p className="error">{error}</p> : null}
      {notice ? <p className="public-notice">{notice}</p> : null}
      {runNotice ? <p className="public-notice">{runNotice}</p> : null}
      <p className="muted-small">{t("automations.optOutNote")}</p>

      <section className="panel">
        <div className="panel-title">
          <h2>{t("automations.rulesTitle")}</h2>
          <span className="muted-small">WhatsApp</span>
        </div>
        {loadingRules ? (
          <p className="table-empty">{t("automations.loadingRules")}</p>
        ) : (
          <div className="automation-rules">
            {rules.map((rule) => {
              const draft = drafts[rule.id] ?? {
                template: rule.template,
                is_active: rule.is_active,
              };
              return (
                <article className="automation-rule" key={rule.id}>
                  <div className="automation-rule-head">
                    <div>
                      <span className="landing-tag">
                        {t(TRIGGER_LABEL_KEY[rule.trigger])}
                      </span>
                      <h3>{rule.name}</h3>
                    </div>
                    <label className="automation-switch">
                      <input
                        type="checkbox"
                        checked={draft.is_active}
                        onChange={(event) =>
                          setDrafts((current) => ({
                            ...current,
                            [rule.id]: {
                              ...draft,
                              is_active: event.target.checked,
                            },
                          }))
                        }
                      />
                      <span>
                        {draft.is_active
                          ? t("automations.active")
                          : t("automations.inactive")}
                      </span>
                    </label>
                  </div>
                  <textarea
                    value={draft.template}
                    onChange={(event) =>
                      setDrafts((current) => ({
                        ...current,
                        [rule.id]: {
                          ...draft,
                          template: event.target.value,
                        },
                      }))
                    }
                    rows={3}
                    maxLength={4000}
                  />
                  <div className="automation-rule-foot">
                    <span className="muted-small">
                      {t("automations.variablesLabel")} {"{first_name}"},{" "}
                      {"{client_name}"}, {"{service}"}, {"{date}"},{" "}
                      {"{time}"}, {"{collaborator}"}, {"{checkin_url}"}
                    </span>
                    <button
                      className="button button-small"
                      type="button"
                      disabled={ruleBusy === rule.id}
                      onClick={() => handleSaveRule(rule)}
                    >
                      {ruleBusy === rule.id
                        ? t("common.saving")
                        : t("automations.saveRule")}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="panel section-gap">
        <div className="panel-title">
          <h2>{t("automations.recentRuns")}</h2>
          <span className="muted-small">{runs.length}</span>
        </div>
        {runs.length === 0 ? (
          <p className="table-empty">{t("automations.noRuns")}</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t("automations.colRule")}</th>
                  <th>{t("automations.colScheduled")}</th>
                  <th>{t("automations.colStatus")}</th>
                  <th>{t("automations.colSent")}</th>
                  <th>{t("automations.colError")}</th>
                </tr>
              </thead>
              <tbody>
                {runs.slice(0, 20).map((run) => (
                  <tr key={run.id}>
                    <td>
                      {ruleNames.get(run.rule_id) ??
                        t("automations.ruleFallback")}
                    </td>
                    <td>
                      {formatIsoDate(run.scheduled_for)}{" "}
                      {formatTime(run.scheduled_for)}
                    </td>
                    <td>
                      <span
                        className={`pill ${
                          run.status === "SENT"
                            ? "pill-active"
                            : run.status === "FAILED"
                              ? "pill-blocked"
                              : ""
                        }`}
                      >
                        {t(STATUS_LABEL_KEY[run.status])}
                      </span>
                    </td>
                    <td>
                      {run.sent_at
                        ? `${formatIsoDate(run.sent_at)} ${formatTime(run.sent_at)}`
                        : "—"}
                    </td>
                    <td>{run.error ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel section-gap">
        <div className="panel-title">
          <h2>{t("automations.birthdayTitle")}</h2>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="field">
            <div className="field-label-row">
              <label htmlFor="birthday-credit">
                {t("automations.birthdayLabel")}
              </label>
              <InfoHint
                text={t("automations.birthdayHint")}
                label={t("automations.birthdayHelpLabel")}
              />
            </div>
            <input
              id="birthday-credit"
              inputMode="decimal"
              value={birthdayCredit}
              onChange={(event) => setBirthdayCredit(event.target.value)}
            />
          </div>
          <p className="muted-small">{t("automations.birthdayNote")}</p>
          <button className="button" type="submit" disabled={saving}>
            {saving ? t("common.saving") : t("automations.saveCredit")}
          </button>
        </form>
      </section>
    </div>
  );
}

import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import {
  ApiError,
  getCommission,
  logout,
  type Commission,
  type Me,
} from "../api";
import {
  disableBiometricUnlock,
  enableBiometricUnlock,
  getBiometricStatus,
  type BiometricStatus,
} from "../biometrics";
import { useI18n } from "../I18nProvider";
import {
  interpolate,
  translateBiometricLabel,
  translateBiometricMessage,
} from "../i18n";
import { roleLabel, type ThemeMode } from "../theme";
import { useTheme } from "../ThemeProvider";

const THEME_OPTIONS: {
  mode: ThemeMode;
  labelKey: string;
  labelFallback: string;
  descriptionKey: string;
  descriptionFallback: string;
}[] = [
  {
    mode: "system",
    labelKey: "profile.themeSystem",
    labelFallback: "Automático (celular)",
    descriptionKey: "profile.themeSystemDescription",
    descriptionFallback: "Acompanha o modo escuro do aparelho.",
  },
  {
    mode: "light",
    labelKey: "profile.themeLight",
    labelFallback: "Claro",
    descriptionKey: "profile.themeLightDescription",
    descriptionFallback: "Usa sempre o tema claro.",
  },
  {
    mode: "dark",
    labelKey: "profile.themeDark",
    labelFallback: "Escuro",
    descriptionKey: "profile.themeDarkDescription",
    descriptionFallback: "Usa sempre o tema escuro.",
  },
];

function commissionText(
  commission: Commission | null,
  t: (key: string, fallback?: string) => string,
): string {
  if (!commission) return t("profile.commissionLoading", "Carregando…");
  const parts: string[] = [];
  if (commission.commission_percentage) {
    parts.push(`${commission.commission_percentage}%`);
  }
  if (parts.length === 0) {
    return t(
      "profile.noCommissionConfigured",
      "Sem comissão configurada",
    );
  }
  const base =
    commission.commission_base === "GROSS"
      ? t("profile.gross", "bruto")
      : t("profile.net", "líquido");
  return interpolate(
    t("profile.commissionOver", "{value} sobre o {base}"),
    { value: parts.join(" + "), base },
  );
}

export function ProfileScreen({
  me,
  onLoggedOut,
}: {
  me: Me;
  onLoggedOut: () => void;
}) {
  const { colors, ui, mode, setMode } = useTheme();
  const { t, locale } = useI18n();
  const [commission, setCommission] = useState<Commission | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [biometricStatus, setBiometricStatus] =
    useState<BiometricStatus | null>(null);
  const [biometricBusy, setBiometricBusy] = useState(false);
  const [biometricError, setBiometricError] = useState<string | null>(null);
  const [biometricNotice, setBiometricNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getCommission()
      .then((data) => {
        if (active) setCommission(data);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof ApiError
              ? err.message
              : t("profile.loadCommissionError", "Falha ao carregar comissão."),
          );
        }
      });
    getBiometricStatus().then((status) => {
      if (active) setBiometricStatus(status);
    });
    return () => {
      active = false;
    };
  }, [t]);

  async function handleLogout() {
    setBusy(true);
    try {
      await logout();
    } finally {
      setBusy(false);
      onLoggedOut();
    }
  }

  async function handleToggleBiometrics() {
    if (!biometricStatus) return;
    setBiometricBusy(true);
    setBiometricError(null);
    setBiometricNotice(null);
    try {
      if (biometricStatus.enabled) {
        await disableBiometricUnlock();
        setBiometricStatus({ ...biometricStatus, enabled: false });
        setBiometricNotice(
          t(
            "profile.biometricDisabled",
            "Desbloqueio por biometria desativado.",
          ),
        );
      } else {
        const result = await enableBiometricUnlock();
        if (!result.ok) {
          setBiometricError(
            result.message
              ? translateBiometricMessage(result.message, locale)
              : t(
                  "profile.biometricEnableError",
                  "Não foi possível ativar a biometria.",
                ),
          );
          return;
        }
        setBiometricStatus(await getBiometricStatus());
        setBiometricNotice(
          t(
            "profile.biometricEnabled",
            "Desbloqueio por biometria ativado.",
          ),
        );
      }
    } finally {
      setBiometricBusy(false);
    }
  }

  const canToggleBiometrics =
    biometricStatus !== null &&
    !biometricBusy &&
    (biometricStatus.available || biometricStatus.enabled);

  return (
    <ScrollView style={ui.screen} contentContainerStyle={ui.scroll}>
      <View style={ui.header}>
        <View style={{ flex: 1 }}>
          <Text style={ui.title}>{t("profile.title", "Perfil")}</Text>
          <Text style={ui.subtitle}>
            {t("profile.subtitle", "Sua sessão e seus ganhos.")}
          </Text>
        </View>
      </View>

      <View style={ui.card}>
        <Text style={{ color: colors.text, fontSize: 20, fontWeight: "700" }}>
          {me.full_name}
        </Text>
        <Text style={{ color: colors.muted, fontSize: 12, marginTop: 4 }}>
          {me.email}
        </Text>
        <View
          style={{
            alignSelf: "flex-start",
            backgroundColor: colors.primarySoft,
            borderRadius: 999,
            paddingHorizontal: 10,
            paddingVertical: 4,
            marginTop: 10,
          }}
        >
          <Text style={{ color: colors.primaryText, fontSize: 11, fontWeight: "700" }}>
            {roleLabel(me.role, locale)}
          </Text>
        </View>
      </View>

      <View style={ui.card}>
        <Text style={ui.sectionTitle}>
          {t("profile.myCommission", "Minha comissão")}
        </Text>
        <Text style={{ color: colors.text, fontSize: 16, fontWeight: "700" }}>
          {commissionText(commission, t)}
        </Text>
        <Text style={{ color: colors.muted, fontSize: 11, marginTop: 6 }}>
          {t(
            "profile.commissionNote",
            "A comissão detalhada por atendimento será exibida no módulo financeiro.",
          )}
        </Text>
        {error ? <Text style={ui.error}>{error}</Text> : null}
      </View>

      <View style={ui.card}>
        <Text style={ui.sectionTitle}>
          {t("profile.settings", "Configurações")}
        </Text>
        <Text style={{ color: colors.muted, fontSize: 12, marginBottom: 10 }}>
          {t("profile.appearance", "Aparência")}
        </Text>
        <View style={{ gap: 8 }}>
          {THEME_OPTIONS.map((option) => {
            const active = mode === option.mode;
            const label = t(option.labelKey, option.labelFallback);
            return (
              <Pressable
                key={option.mode}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                accessibilityLabel={interpolate(
                  t("profile.themeAccessibility", "Tema {theme}"),
                  { theme: label },
                )}
                onPress={() => setMode(option.mode)}
                style={{
                  borderColor: active ? colors.primary : colors.border,
                  borderWidth: 1,
                  borderRadius: 12,
                  backgroundColor: active ? colors.primarySoft : colors.surfaceAlt,
                  padding: 12,
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        color: active ? colors.primaryText : colors.text,
                        fontSize: 13,
                        fontWeight: "700",
                      }}
                    >
                      {label}
                    </Text>
                    <Text
                      style={{ color: colors.muted, fontSize: 11, marginTop: 2 }}
                    >
                      {t(option.descriptionKey, option.descriptionFallback)}
                    </Text>
                  </View>
                  <Text
                    style={{
                      color: active ? colors.primaryText : colors.muted,
                      fontSize: 14,
                      fontWeight: "700",
                    }}
                  >
                    {active ? "✓" : ""}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={ui.card}>
        <Text style={ui.sectionTitle}>
          {t("profile.security", "Segurança")}
        </Text>
        <Text style={{ color: colors.text, fontSize: 13, fontWeight: "700" }}>
          {t("profile.biometricUnlock", "Desbloqueio por biometria")}
        </Text>
        <Text style={{ color: colors.muted, fontSize: 11, marginTop: 3 }}>
          {biometricStatus === null
            ? t("profile.biometricChecking", "Verificando disponibilidade…")
            : biometricStatus.enabled && !biometricStatus.available
              ? t(
                  "profile.biometricEnabledUnavailable",
                  "Ativo, mas indisponível neste aparelho (sem hardware ou biometria cadastrada).",
                )
              : !biometricStatus.available
                ? t(
                    "profile.biometricUnavailable",
                    "Indisponível neste aparelho (sem hardware ou biometria cadastrada).",
                  )
                : biometricStatus.enabled
                  ? interpolate(
                      t(
                        "profile.biometricActiveWith",
                        "Ativo com {method} para desbloquear a sessão.",
                      ),
                      {
                        method: translateBiometricLabel(
                          biometricStatus.label,
                          locale,
                        ).toLowerCase(),
                      },
                    )
                  : interpolate(
                      t(
                        "profile.biometricAvailableWith",
                        "Disponível com {method}.",
                      ),
                      {
                        method: translateBiometricLabel(
                          biometricStatus.label,
                          locale,
                        ).toLowerCase(),
                      },
                    )}
        </Text>
        <Pressable
          accessibilityRole="button"
          disabled={!canToggleBiometrics}
          onPress={() => void handleToggleBiometrics()}
          style={[
            ui.buttonGhost,
            { marginTop: 10 },
            canToggleBiometrics ? null : ui.buttonDisabled,
          ]}
        >
          <Text
            style={[
              ui.buttonGhostText,
              biometricStatus?.enabled
                ? { color: colors.danger }
                : { color: colors.primaryText },
            ]}
          >
            {biometricBusy
              ? t("common.wait", "Aguarde…")
              : biometricStatus?.enabled
                ? t("profile.disableBiometric", "Desativar biometria")
                : t("profile.enableBiometric", "Ativar biometria")}
          </Text>
        </Pressable>
        {biometricError ? (
          <Text style={ui.error}>{biometricError}</Text>
        ) : null}
        {biometricNotice ? (
          <Text style={{ color: colors.success, fontSize: 11, marginTop: 8 }}>
            {biometricNotice}
          </Text>
        ) : null}
        <Text style={{ color: colors.muted, fontSize: 10, marginTop: 8, lineHeight: 15 }}>
          {t(
            "profile.tokenNote",
            "Os tokens continuam no SecureStore e sua senha nunca é armazenada no aplicativo.",
          )}
        </Text>
      </View>

      <View style={ui.card}>
        <Text style={ui.sectionTitle}>
          {t("profile.clinic", "Clínica")}
        </Text>
        <Text style={{ color: colors.muted, fontSize: 12 }}>
          {interpolate(t("profile.tenant", "Tenant: {id}…"), {
            id: me.tenant_id.slice(0, 8),
          })}
        </Text>
        <Text style={{ color: colors.muted, fontSize: 12, marginTop: 4 }}>
          {t("profile.version", "Sora Studio Mobile · v0.1.0")}
        </Text>
      </View>

      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={handleLogout}
        style={[
          ui.buttonGhost,
          { borderColor: colors.dangerBorder, marginTop: 4 },
          busy ? ui.buttonDisabled : null,
        ]}
      >
        <Text style={[ui.buttonGhostText, { color: colors.danger }]}>
          {busy
            ? t("profile.loggingOut", "Saindo…")
            : t("profile.logout", "Sair da conta")}
        </Text>
      </Pressable>
    </ScrollView>
  );
}

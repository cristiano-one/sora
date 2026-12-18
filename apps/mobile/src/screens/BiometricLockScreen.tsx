import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";

import { authenticateWithBiometrics } from "../biometrics";
import { useI18n } from "../I18nProvider";
import {
  biometricAuthErrorKey,
  interpolate,
  translateBiometricLabel,
} from "../i18n";
import { useTheme } from "../ThemeProvider";

export function BiometricLockScreen({
  label,
  onUnlocked,
  onUsePassword,
}: {
  label: string;
  onUnlocked: () => void | Promise<void>;
  onUsePassword: () => void | Promise<void>;
}) {
  const { colors, ui } = useTheme();
  const { t, locale } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const method = translateBiometricLabel(label, locale).toLowerCase();

  const unlock = useCallback(async () => {
    setBusy(true);
    setError(null);
    const result = await authenticateWithBiometrics(
      t(
        "biometric.lockPrompt",
        "Desbloquear sua sessão na Sora Studio",
      ),
    );
    setBusy(false);
    if (result.success) {
      void onUnlocked();
      return;
    }
    setError(t(biometricAuthErrorKey(result.error)));
  }, [onUnlocked, t]);

  useEffect(() => {
    // Solicita a biometria uma vez ao abrir a tela de bloqueio.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void unlock();
  }, [unlock]);

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.bg,
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
      }}
    >
      <View
        style={{
          width: 64,
          height: 64,
          borderRadius: 20,
          backgroundColor: colors.primary,
          alignItems: "center",
          justifyContent: "center",
          marginBottom: 18,
        }}
      >
        <Text
          style={{
            color: colors.onPrimary,
            fontSize: 28,
            fontWeight: "800",
          }}
        >
          S
        </Text>
      </View>
      <Text style={[ui.title, { textAlign: "center" }]}>
        {t("biometric.lockedTitle", "Sessão bloqueada")}
      </Text>
      <Text
        style={[
          ui.subtitle,
          { textAlign: "center", marginBottom: 20, maxWidth: 300 },
        ]}
      >
        {interpolate(
          t(
            "biometric.lockedHint",
            "Use {method} para desbloquear sua sessão salva com segurança.",
          ),
          { method },
        )}
      </Text>

      {error ? (
        <Text style={[ui.error, { width: "100%", marginBottom: 12 }]}>
          {error}
        </Text>
      ) : null}

      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={() => void unlock()}
        style={[ui.button, { width: "100%" }, busy ? ui.buttonDisabled : null]}
      >
        {busy ? (
          <ActivityIndicator color={colors.onPrimary} />
        ) : (
          <Text style={ui.buttonText}>
            {interpolate(
              t("biometric.unlockButton", "Desbloquear com {method}"),
              { method },
            )}
          </Text>
        )}
      </Pressable>

      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={() => void onUsePassword()}
        style={[ui.buttonGhost, { width: "100%", marginTop: 10 }]}
      >
        <Text style={ui.buttonGhostText}>
          {t("biometric.usePassword", "Entrar com senha")}
        </Text>
      </Pressable>
    </View>
  );
}

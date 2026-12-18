import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";

import { ApiError, getMe, login } from "../api";
import { useI18n } from "../I18nProvider";
import { useTheme } from "../ThemeProvider";

export function LoginScreen({
  onLogged,
}: {
  onLogged: (me: Awaited<ReturnType<typeof getMe>>) => void;
}) {
  const { colors, ui } = useTheme();
  const { t } = useI18n();
  const [tenantSlug, setTenantSlug] = useState("demo");
  const [email, setEmail] = useState("demo@example.com");
  const [password, setPassword] = useState("demo12345");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleLogin() {
    setError(null);
    setBusy(true);
    try {
      await login({ tenant_slug: tenantSlug.trim(), email: email.trim(), password });
      const me = await getMe();
      onLogged(me);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : t("login.error"),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.bg }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: 22 }}>
        <View style={{ alignItems: "center", marginBottom: 22 }}>
          <View
            style={{
              width: 54,
              height: 54,
              borderRadius: 16,
              backgroundColor: colors.primary,
              alignItems: "center",
              justifyContent: "center",
              marginBottom: 14,
            }}
          >
            <Text style={{ color: colors.onPrimary, fontSize: 24, fontWeight: "700" }}>S</Text>
          </View>
          <Text style={ui.title}>Sora Studio</Text>
          <Text style={ui.subtitle}>{t("login.tagline")}</Text>
        </View>

        <View style={ui.card}>
          <Text style={ui.label}>{t("login.clinic")}</Text>
          <TextInput
            autoCapitalize="none"
            autoCorrect={false}
            style={ui.input}
            value={tenantSlug}
            onChangeText={setTenantSlug}
            placeholder={t("login.clinicPlaceholder", "demo")}
            placeholderTextColor={colors.placeholder}
          />
          <Text style={ui.label}>{t("login.email")}</Text>
          <TextInput
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            style={ui.input}
            value={email}
            onChangeText={setEmail}
            placeholder={t("login.emailPlaceholder")}
            placeholderTextColor={colors.placeholder}
          />
          <Text style={ui.label}>{t("login.password")}</Text>
          <TextInput
            secureTextEntry
            style={ui.input}
            value={password}
            onChangeText={setPassword}
            placeholder={t("login.passwordPlaceholder")}
            placeholderTextColor={colors.placeholder}
          />
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={handleLogin}
            style={[ui.button, busy ? ui.buttonDisabled : null]}
          >
            {busy ? (
              <ActivityIndicator color="white" />
            ) : (
              <Text style={ui.buttonText}>{t("login.submit")}</Text>
            )}
          </Pressable>
          {error ? <Text style={ui.error}>{error}</Text> : null}
        </View>

        <Text style={[ui.subtitle, { textAlign: "center", marginTop: 14 }]}>
          {t("login.securityNote")}
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

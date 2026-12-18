import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";

import {
  ApiError,
  getMe,
  logout,
  type Appointment,
  type Me,
} from "./src/api";
import { hasStoredSession, hydrateTokens } from "./src/auth";
import {
  authenticateWithBiometrics,
  enableBiometricUnlock,
  getBiometricStatus,
  shouldLockSessionWithBiometrics,
} from "./src/biometrics";
import { AgendaScreen } from "./src/screens/AgendaScreen";
import { AutomationsScreen } from "./src/screens/AutomationsScreen";
import { BiometricLockScreen } from "./src/screens/BiometricLockScreen";
import { ClientsScreen } from "./src/screens/ClientsScreen";
import { ComandaScreen } from "./src/screens/ComandaScreen";
import { CommandScreen } from "./src/screens/CommandScreen";
import { FinanceScreen } from "./src/screens/FinanceScreen";
import { HomeScreen } from "./src/screens/HomeScreen";
import { InboxScreen } from "./src/screens/InboxScreen";
import { LoginScreen } from "./src/screens/LoginScreen";
import { ProfileScreen } from "./src/screens/ProfileScreen";
import { TeamScreen } from "./src/screens/TeamScreen";
import { I18nProvider, useI18n } from "./src/I18nProvider";
import {
  getActiveLocale,
  interpolate,
  translate,
  translateBiometricLabel,
  translateBiometricMessage,
} from "./src/i18n";
import { ThemeProvider, useTheme } from "./src/ThemeProvider";
import { getVisibleTabs, type Tab } from "./src/tabs";
import type { ThemeColors } from "./src/theme";
import type { ChatMessage } from "./src/voice";

const topInset =
  Platform.OS === "android" ? (RNStatusBar.currentHeight ?? 0) + 8 : 0;

export default function App() {
  return (
    <I18nProvider>
      <ThemeProvider>
        <AppContent />
      </ThemeProvider>
    </I18nProvider>
  );
}

function AppContent() {
  const { colors, isDark, applyTenantTheme } = useTheme();
  const { t, locale } = useI18n();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const safeAreaStyle = useMemo(
    () => ({
      flex: 1,
      backgroundColor: colors.bg,
      paddingTop: topInset,
    }),
    [colors.bg],
  );

  const [booting, setBooting] = useState(true);
  const [me, setMe] = useState<Me | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [bootAttempt, setBootAttempt] = useState(0);
  const [tab, setTab] = useState<Tab>("home");
  const [comandaAppointmentId, setComandaAppointmentId] = useState<
    string | null
  >(null);
  const [biometricLocked, setBiometricLocked] = useState(false);
  const [biometricLabel, setBiometricLabel] = useState("Biometria");
  const [commandMessages, setCommandMessages] = useState<ChatMessage[]>([]);
  const [commandConversationId, setCommandConversationId] = useState<
    string | null
  >(null);

  const activeTabColor = colors.success;
  const statusBarStyle = isDark ? "light" : "dark";

  useEffect(() => {
    let active = true;
    async function boot() {
      try {
        await hydrateTokens();
        const hasSession = await hasStoredSession();
        if (hasSession) {
          const status = await shouldLockSessionWithBiometrics(true);
          if (status.locked) {
            if (!active) return;
            setBiometricLabel(status.label);
            setBiometricLocked(true);
            return;
          }
        }
        const user = await getMe();
        if (!active) return;
        setMe(user);
        void applyTenantTheme(user);
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          setMe(null);
          return;
        }
        setBootError(
          err instanceof ApiError
            ? err.message
            : translate(
                getActiveLocale(),
                "app.connectionFallback",
                "Não foi possível conectar ao servidor. Verifique a conexão.",
              ),
        );
      } finally {
        if (active) setBooting(false);
      }
    }
    void boot();
    return () => {
      active = false;
    };
  }, [bootAttempt, applyTenantTheme]);

  async function offerBiometricsAfterLogin() {
    try {
      const status = await getBiometricStatus();
      if (!status.available) return;
      const method = translateBiometricLabel(status.label, locale).toLowerCase();
      if (status.enabled) {
        // Oferece desbloquear a sessão com a biometria; se cancelar/falhar,
        // o login normal segue funcionando como fallback.
        await authenticateWithBiometrics(
          t(
            "biometric.unlockSessionPrompt",
            "Desbloquear sessão Sora Studio",
          ),
        );
        return;
      }
      Alert.alert(
        t("biometric.alertTitle", "Desbloqueio por biometria"),
        interpolate(
          t(
            "biometric.enablePrompt",
            "Deseja usar {method} para desbloquear sua sessão nas próximas vezes?",
          ),
          { method },
        ),
        [
          { text: t("common.notNow", "Agora não"), style: "cancel" },
          {
            text: t("common.activate", "Ativar"),
            onPress: () => {
              void (async () => {
                const result = await enableBiometricUnlock();
                if (
                  !result.ok &&
                  result.message &&
                  !result.message.includes("cancelado")
                ) {
                  Alert.alert(
                    t("biometric.label", "Biometria"),
                    translateBiometricMessage(result.message, locale),
                  );
                }
              })();
            },
          },
        ],
      );
    } catch {
      // Fallback silencioso para o login normal.
    }
  }

  function handleLoggedIn(user: Me) {
    setMe(user);
    setBootError(null);
    setBiometricLocked(false);
    setTab("home");
    setComandaAppointmentId(null);
    setCommandMessages([]);
    setCommandConversationId(null);
    void applyTenantTheme(user);
    void offerBiometricsAfterLogin();
  }

  function handleLoggedOut() {
    setMe(null);
    setBootError(null);
    setBiometricLocked(false);
    setTab("home");
    setComandaAppointmentId(null);
    setCommandMessages([]);
    setCommandConversationId(null);
    void applyTenantTheme(null);
  }

  const handleBiometricUnlocked = useCallback(async () => {
    setBooting(true);
    setBootError(null);
    try {
      const user = await getMe();
      setMe(user);
      setBiometricLocked(false);
      void applyTenantTheme(user);
    } catch (err) {
      setBiometricLocked(false);
      if (err instanceof ApiError && err.status === 401) {
        setMe(null);
      } else {
        setBootError(
          err instanceof ApiError
            ? err.message
            : t(
                "app.connectionFallback",
                "Não foi possível conectar ao servidor. Verifique a conexão.",
              ),
        );
      }
    } finally {
      setBooting(false);
    }
  }, [applyTenantTheme, t]);

  const handleBiometricUsePassword = useCallback(async () => {
    setBooting(true);
    try {
      await logout();
    } finally {
      setBiometricLocked(false);
      setMe(null);
      setBootError(null);
      setBooting(false);
      setTab("home");
      setComandaAppointmentId(null);
      setCommandMessages([]);
      setCommandConversationId(null);
      void applyTenantTheme(null);
    }
  }, [applyTenantTheme]);

  const handleInitialComandaHandled = useCallback(() => {
    setComandaAppointmentId(null);
  }, []);

  const handleOpenComanda = useCallback((appointment: Appointment) => {
    setComandaAppointmentId(appointment.id);
    setTab("comanda");
  }, []);

  if (booting) {
    return (
      <SafeAreaView style={[styles.center, safeAreaStyle]}>
        <StatusBar style={statusBarStyle} />
        <ActivityIndicator color={colors.primaryText} />
        <Text style={styles.loading}>{t("app.loadingSession")}</Text>
      </SafeAreaView>
    );
  }

  if (biometricLocked) {
    return (
      <SafeAreaView style={safeAreaStyle}>
        <StatusBar style={statusBarStyle} />
        <BiometricLockScreen
          label={biometricLabel}
          onUnlocked={handleBiometricUnlocked}
          onUsePassword={handleBiometricUsePassword}
        />
      </SafeAreaView>
    );
  }

  if (!me) {
    if (bootError) {
      return (
        <SafeAreaView style={[styles.center, safeAreaStyle]}>
          <StatusBar style={statusBarStyle} />
          <Text style={styles.retryTitle}>{t("app.connectionError")}</Text>
          <Text style={styles.retryText}>{bootError}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setBootError(null);
              setBooting(true);
              setBootAttempt((current) => current + 1);
            }}
            style={styles.retryButton}
          >
            <Text style={styles.retryButtonText}>{t("app.retry")}</Text>
          </Pressable>
        </SafeAreaView>
      );
    }
    return (
      <SafeAreaView style={safeAreaStyle}>
        <StatusBar style={statusBarStyle} />
        <LoginScreen onLogged={handleLoggedIn} />
      </SafeAreaView>
    );
  }

  const tabs = getVisibleTabs(me);

  return (
    <SafeAreaView style={safeAreaStyle}>
      <StatusBar style={statusBarStyle} />
      <View style={{ flex: 1 }}>
        {tab === "home" ? (
          <HomeScreen
            me={me}
            onOpenAgenda={() => setTab("agenda")}
            onOpenClients={() => setTab("clients")}
            onOpenProfile={() => setTab("profile")}
          />
        ) : null}
        {tab === "agenda" ? (
          <AgendaScreen me={me} onOpenComanda={handleOpenComanda} />
        ) : null}
        {tab === "command" ? (
          <CommandScreen
            me={me}
            messages={commandMessages}
            setMessages={setCommandMessages}
            conversationId={commandConversationId}
            setConversationId={setCommandConversationId}
          />
        ) : null}
        {tab === "inbox" ? <InboxScreen me={me} /> : null}
        {tab === "comanda" ? (
          <ComandaScreen
            me={me}
            initialAppointmentId={comandaAppointmentId}
            onInitialAppointmentHandled={handleInitialComandaHandled}
          />
        ) : null}
        {tab === "finance" ? <FinanceScreen me={me} /> : null}
        {tab === "automations" ? <AutomationsScreen /> : null}
        {tab === "clients" ? <ClientsScreen /> : null}
        {tab === "team" ? <TeamScreen /> : null}
        {tab === "profile" ? (
          <ProfileScreen me={me} onLoggedOut={handleLoggedOut} />
        ) : null}
      </View>

      <View style={styles.tabBar}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabBarContent}
        >
          {tabs.map((item) => {
            const active = tab === item.key;
            return (
              <Pressable
                key={item.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => setTab(item.key)}
                style={[styles.tab, item.wide ? styles.tabWide : null]}
              >
                <Text
                  style={[
                    styles.tabIcon,
                    active ? styles.tabIconActive : null,
                    { color: active ? activeTabColor : colors.muted },
                  ]}
                >
                  {item.icon}
                </Text>
                <Text
                  numberOfLines={1}
                  ellipsizeMode="tail"
                  style={[
                    styles.tabLabel,
                    active ? styles.tabLabelActive : null,
                    { color: active ? activeTabColor : colors.muted },
                  ]}
                >
                  {t(`tab.${item.key}`, item.label)}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    center: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.bg,
    },
    loading: {
      color: colors.muted,
      fontSize: 13,
      marginTop: 10,
    },
    retryTitle: {
      color: colors.text,
      fontSize: 16,
      fontWeight: "700",
      marginBottom: 8,
    },
    retryText: {
      color: colors.muted,
      fontSize: 13,
      textAlign: "center",
      marginBottom: 16,
      paddingHorizontal: 24,
    },
    retryButton: {
      backgroundColor: colors.primary,
      borderRadius: 10,
      paddingHorizontal: 20,
      paddingVertical: 12,
    },
    retryButtonText: {
      color: colors.onPrimary,
      fontSize: 13,
      fontWeight: "700",
    },
    tabBar: {
      borderTopColor: colors.border,
      borderTopWidth: 1,
      backgroundColor: colors.surface,
    },
    tabBarContent: {
      flexGrow: 1,
      justifyContent: "space-between",
      alignItems: "center",
      paddingTop: 8,
      paddingBottom: 10,
      paddingHorizontal: 4,
    },
    tab: {
      minWidth: 64,
      paddingHorizontal: 6,
      alignItems: "center",
      gap: 2,
    },
    tabWide: {
      minWidth: 84,
    },
    tabIcon: {
      fontSize: 20,
      fontWeight: "600",
    },
    tabIconActive: {
      fontWeight: "800",
    },
    tabLabel: {
      fontSize: 11.5,
      fontWeight: "600",
    },
    tabLabelActive: {
      fontWeight: "800",
    },
  });
}

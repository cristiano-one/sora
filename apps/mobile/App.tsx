import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  SafeAreaView,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";

import { ApiError, getMe, getTenantSettings, type Me } from "./src/api";
import { hydrateTokens } from "./src/auth";
import { canAccessInbox } from "./src/inbox";
import { AgendaScreen } from "./src/screens/AgendaScreen";
import { ClientsScreen } from "./src/screens/ClientsScreen";
import { CommandScreen } from "./src/screens/CommandScreen";
import { HomeScreen } from "./src/screens/HomeScreen";
import { InboxScreen } from "./src/screens/InboxScreen";
import { LoginScreen } from "./src/screens/LoginScreen";
import { ProfileScreen } from "./src/screens/ProfileScreen";
import { TeamScreen } from "./src/screens/TeamScreen";
import { colors } from "./src/theme";
import type { ChatMessage } from "./src/voice";

const topInset =
  Platform.OS === "android" ? (RNStatusBar.currentHeight ?? 0) + 8 : 0;

const safeAreaStyle = {
  flex: 1,
  backgroundColor: colors.bg,
  paddingTop: topInset,
} as const;

type Tab =
  | "home"
  | "command"
  | "agenda"
  | "inbox"
  | "clients"
  | "team"
  | "profile";

export default function App() {
  const [booting, setBooting] = useState(true);
  const [me, setMe] = useState<Me | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [bootAttempt, setBootAttempt] = useState(0);
  const [tab, setTab] = useState<Tab>("home");
  const [primary, setPrimary] = useState(colors.primary);
  const [commandMessages, setCommandMessages] = useState<ChatMessage[]>([]);
  const [commandConversationId, setCommandConversationId] = useState<
    string | null
  >(null);

  const loadTheme = useCallback(async (user: Me) => {
    if (user.role !== "OWNER" && user.role !== "ADMIN") {
      setPrimary(colors.primary);
      return;
    }
    try {
      const settings = await getTenantSettings();
      setPrimary(settings.theme_primary_color);
    } catch {
      setPrimary(colors.primary);
    }
  }, []);

  useEffect(() => {
    let active = true;
    hydrateTokens()
      .then(() => getMe())
      .then((user) => {
        if (!active) return;
        setMe(user);
        void loadTheme(user);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          setMe(null);
          return;
        }
        setBootError(
          err instanceof ApiError
            ? err.message
            : "Não foi possível conectar ao servidor. Verifique a conexão.",
        );
      })
      .finally(() => {
        if (active) setBooting(false);
      });
    return () => {
      active = false;
    };
  }, [loadTheme, bootAttempt]);

  function handleLoggedIn(user: Me) {
    setMe(user);
    setBootError(null);
    setTab("home");
    setCommandMessages([]);
    setCommandConversationId(null);
    void loadTheme(user);
  }

  function handleLoggedOut() {
    setMe(null);
    setBootError(null);
    setTab("home");
    setPrimary(colors.primary);
    setCommandMessages([]);
    setCommandConversationId(null);
  }

  if (booting) {
    return (
      <SafeAreaView style={[styles.center, safeAreaStyle]}>
        <StatusBar style="dark" />
        <ActivityIndicator color={colors.primary} />
        <Text style={styles.loading}>Carregando sessão…</Text>
      </SafeAreaView>
    );
  }

  if (!me) {
    if (bootError) {
      return (
        <SafeAreaView style={[styles.center, safeAreaStyle]}>
          <StatusBar style="dark" />
          <Text style={styles.retryTitle}>Não foi possível conectar</Text>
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
            <Text style={styles.retryButtonText}>Tentar novamente</Text>
          </Pressable>
        </SafeAreaView>
      );
    }
    return (
      <SafeAreaView style={safeAreaStyle}>
        <StatusBar style="dark" />
        <LoginScreen onLogged={handleLoggedIn} />
      </SafeAreaView>
    );
  }

  const isManager = me.role === "OWNER" || me.role === "ADMIN";
  const inboxEnabled = canAccessInbox(me);
  const tabs: { key: Tab; label: string; icon: string; wide?: boolean }[] = [
    { key: "home", label: "Início", icon: "⌂" },
    { key: "command", label: "Comando", icon: "✦" },
    { key: "agenda", label: "Agenda", icon: "▤" },
    ...(inboxEnabled
      ? [
          {
            key: "inbox" as Tab,
            label: "Atendimento",
            icon: "✉",
            wide: true,
          },
        ]
      : []),
    { key: "clients", label: "Clientes", icon: "◎" },
    ...(isManager ? [{ key: "team" as Tab, label: "Equipe", icon: "◈" }] : []),
    { key: "profile", label: "Perfil", icon: "◉" },
  ];

  return (
    <SafeAreaView style={safeAreaStyle}>
      <StatusBar style="dark" />
      <View style={{ flex: 1 }}>
        {tab === "home" ? (
          <HomeScreen
            me={me}
            onOpenAgenda={() => setTab("agenda")}
            onOpenClients={() => setTab("clients")}
            onOpenProfile={() => setTab("profile")}
          />
        ) : null}
        {tab === "agenda" ? <AgendaScreen me={me} /> : null}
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
        {tab === "clients" ? <ClientsScreen /> : null}
        {tab === "team" ? <TeamScreen /> : null}
        {tab === "profile" ? (
          <ProfileScreen me={me} onLoggedOut={handleLoggedOut} />
        ) : null}
      </View>

      <View style={styles.tabBar}>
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
                  { color: active ? primary : colors.muted },
                ]}
              >
                {item.icon}
              </Text>
              <Text
                numberOfLines={1}
                ellipsizeMode="tail"
                style={[
                  styles.tabLabel,
                  { color: active ? primary : colors.muted },
                ]}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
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
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "700",
  },
  tabBar: {
    flexDirection: "row",
    borderTopColor: colors.border,
    borderTopWidth: 1,
    backgroundColor: colors.surface,
    paddingTop: 8,
    paddingBottom: 10,
  },
  tab: {
    flex: 1,
    alignItems: "center",
    gap: 2,
  },
  tabWide: {
    flex: 1.4,
  },
  tabIcon: {
    fontSize: 18,
  },
  tabLabel: {
    fontSize: 10,
    fontWeight: "700",
  },
});

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  Text,
  TextInput,
  View,
} from "react-native";

import {
  addScoreEvent,
  ApiError,
  getClients,
  getMe,
  type Client,
  type Me,
} from "../api";
import { useI18n } from "../I18nProvider";
import { interpolate } from "../i18n";
import { supportsMedicalRecords } from "../profiles";
import { ClientRecordScreen } from "./ClientRecordScreen";
import { useTheme } from "../ThemeProvider";

export function ClientsScreen() {
  const { colors, ui } = useTheme();
  const { t } = useI18n();
  const [clients, setClients] = useState<Client[]>([]);
  const [me, setMe] = useState<Me | null>(null);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [actionId, setActionId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      const [clientData, meData] = await Promise.all([
        getClients(),
        getMe(),
      ]);
      setClients(clientData);
      setMe(meData);
      setError(null);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("clients.loadError", "Falha ao carregar clientes."),
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [t]);

  useEffect(() => {
    // Fetch inicial; o loading já nasce verdadeiro.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return clients;
    return clients.filter(
      (client) =>
        client.full_name.toLowerCase().includes(term) ||
        client.phone.toLowerCase().includes(term),
    );
  }, [clients, search]);

  async function handleScore(
    client: Client,
    rating: "POSITIVE" | "NEGATIVE",
  ) {
    setActionId(client.id);
    setError(null);
    try {
      const result = await addScoreEvent(client.id, rating);
      setClients((current) =>
        current.map((item) =>
          item.id === client.id ? { ...item, score: result.score_after } : item,
        ),
      );
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("clients.scoreError", "Falha ao registrar score."),
      );
    } finally {
      setActionId(null);
    }
  }

  if (selectedClient) {
    return (
      <ClientRecordScreen
        client={selectedClient}
        onBack={() => setSelectedClient(null)}
      />
    );
  }

  return (
    <View style={ui.screen}>
      <FlatList
        contentContainerStyle={ui.scroll}
        data={filtered}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />
        }
        ListHeaderComponent={
          <View>
            <View style={ui.header}>
              <View style={{ flex: 1 }}>
                <Text style={ui.title}>{t("clients.title", "Clientes")}</Text>
                <Text style={ui.subtitle}>
                  {t(
                    "clients.subtitle",
                    "Avaliação pós-atendimento e score confidencial.",
                  )}
                </Text>
              </View>
            </View>
            <TextInput
              style={ui.input}
              value={search}
              onChangeText={setSearch}
              placeholder={t(
                "clients.searchPlaceholder",
                "Buscar por nome ou telefone",
              )}
              placeholderTextColor={colors.placeholder}
            />
            {error ? <Text style={ui.error}>{error}</Text> : null}
            {loading ? (
              <ActivityIndicator style={{ marginVertical: 24 }} color={colors.primaryText} />
            ) : null}
          </View>
        }
        ListEmptyComponent={
          loading ? undefined : (
            <Text style={ui.empty}>
              {t("clients.empty", "Nenhum cliente encontrado.")}
            </Text>
          )
        }
        renderItem={({ item }) => {
          const busy = actionId === item.id;
          return (
            <View style={ui.card}>
              <View style={ui.spaceBetween}>
                <View style={{ flex: 1 }}>
                  <Text
                    style={{
                      color: colors.text,
                      fontSize: 14,
                      fontWeight: "700",
                    }}
                  >
                    {item.full_name}
                  </Text>
                  <Text style={{ color: colors.muted, fontSize: 12, marginTop: 2 }}>
                    {item.phone}
                  </Text>
                  {item.email ? (
                    <Text style={{ color: colors.muted, fontSize: 11, marginTop: 2 }}>
                      {item.email}
                    </Text>
                  ) : null}
                </View>
                <View style={{ alignItems: "flex-end", gap: 6 }}>
                  <View
                    style={{
                      backgroundColor: colors.primarySoft,
                      borderRadius: 999,
                      paddingHorizontal: 10,
                      paddingVertical: 4,
                    }}
                  >
                    <Text
                      style={{
                        color: colors.primaryText,
                        fontSize: 12,
                        fontWeight: "700",
                      }}
                    >
                      {interpolate(t("clients.score", "Score {score}"), {
                        score: item.score,
                      })}
                    </Text>
                  </View>
                  {item.is_blocked ? (
                    <Text style={{ color: colors.danger, fontSize: 11, fontWeight: "700" }}>
                      {t("clients.blocked", "Bloqueado")}
                    </Text>
                  ) : null}
                </View>
              </View>

              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  gap: 8,
                  marginTop: 12,
                }}
              >
                {supportsMedicalRecords(me?.business_profile) ? (
                  <Pressable
                    onPress={() => setSelectedClient(item)}
                    style={[ui.buttonGhost, { borderColor: colors.primary }]}
                  >
                    <Text
                      style={[ui.buttonGhostText, { color: colors.primaryText }]}
                    >
                      {t("record.open", "Prontuário")}
                    </Text>
                  </Pressable>
                ) : null}
                <Pressable
                  disabled={busy}
                  onPress={() => handleScore(item, "POSITIVE")}
                  style={[ui.buttonGhost, { borderColor: colors.successBorderSoft }]}
                >
                  <Text style={[ui.buttonGhostText, { color: colors.success }]}>
                    {t("clients.positive", "+5 positivo")}
                  </Text>
                </Pressable>
                <Pressable
                  disabled={busy}
                  onPress={() => handleScore(item, "NEGATIVE")}
                  style={[ui.buttonGhost, { borderColor: colors.dangerBorder }]}
                >
                  <Text style={[ui.buttonGhostText, { color: colors.danger }]}>
                    {t("clients.negative", "−10 negativo")}
                  </Text>
                </Pressable>
              </View>
            </View>
          );
        }}
      />
    </View>
  );
}

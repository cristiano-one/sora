import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Text, View } from "react-native";

import { ApiError, getUsers, type UserSummary } from "../api";
import { useI18n } from "../I18nProvider";
import { roleLabel } from "../theme";
import { useTheme } from "../ThemeProvider";

function commissionLabel(
  user: UserSummary,
  t: (key: string, fallback?: string) => string,
): string {
  const parts: string[] = [];
  if (user.commission_percentage) parts.push(`${user.commission_percentage}%`);
  if (parts.length === 0) return t("team.noCommission", "Sem comissão");
  return `${parts.join(" + ")} · ${
    user.commission_base === "GROSS"
      ? t("team.gross", "bruto")
      : t("team.net", "líquido")
  }`;
}

function employmentLabel(
  user: UserSummary,
  t: (key: string, fallback?: string) => string,
): string | null {
  const employmentType = user.employment_type;
  if (!employmentType) return null;
  return t(`team.employment.${employmentType}`, employmentType);
}

export function TeamScreen() {
  const { colors, ui } = useTheme();
  const { t, locale } = useI18n();
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getUsers()
      .then((data) => {
        if (active) setUsers(data);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof ApiError
              ? err.message
              : t("team.loadError", "Falha ao carregar equipe."),
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [t]);

  return (
    <View style={ui.screen}>
      <FlatList
        contentContainerStyle={ui.scroll}
        data={users}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={
          <View>
            <View style={ui.header}>
              <View style={{ flex: 1 }}>
                <Text style={ui.title}>{t("team.title", "Equipe")}</Text>
                <Text style={ui.subtitle}>
                  {t(
                    "team.subtitle",
                    "Profissionais, papéis e regras de comissão.",
                  )}
                </Text>
              </View>
            </View>
            {error ? <Text style={ui.error}>{error}</Text> : null}
            {loading ? (
              <ActivityIndicator style={{ marginVertical: 24 }} color={colors.primaryText} />
            ) : null}
          </View>
        }
        ListEmptyComponent={
          loading ? undefined : (
            <Text style={ui.empty}>
              {t("team.empty", "Nenhum usuário encontrado.")}
            </Text>
          )
        }
        renderItem={({ item }) => {
          const employment = employmentLabel(item, t);
          return (
            <View style={ui.card}>
              <View style={ui.spaceBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontSize: 14, fontWeight: "700" }}>
                    {item.full_name}
                  </Text>
                  <Text style={{ color: colors.muted, fontSize: 11, marginTop: 2 }}>
                    {item.email}
                  </Text>
                </View>
                <Text
                  style={{
                    color: item.is_active ? colors.success : colors.muted,
                    fontSize: 11,
                    fontWeight: "700",
                  }}
                >
                  {item.is_active
                    ? t("team.active", "Ativo")
                    : t("team.inactive", "Inativo")}
                </Text>
              </View>
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginTop: 10,
                  gap: 10,
                }}
              >
                <View
                  style={{
                    flex: 1,
                    flexDirection: "row",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 6,
                  }}
                >
                  <Text
                    style={{
                      color: colors.primaryText,
                      fontSize: 12,
                      fontWeight: "700",
                      flexShrink: 1,
                    }}
                  >
                    {roleLabel(item.role, locale)}
                    {item.role === "COLLABORATOR" && item.can_manage_ai_inbox
                      ? ` · ${t("team.inboxPermission", "Atendimento")}`
                      : ""}
                  </Text>
                  {employment ? (
                    <Text
                      style={{
                        color: colors.muted,
                        backgroundColor: colors.neutralSoft,
                        fontSize: 9,
                        fontWeight: "700",
                        paddingHorizontal: 6,
                        paddingVertical: 2,
                        borderRadius: 6,
                        overflow: "hidden",
                      }}
                    >
                      {employment}
                    </Text>
                  ) : null}
                </View>
                <Text style={{ color: colors.muted, fontSize: 11, flexShrink: 1, textAlign: "right" }}>
                  {commissionLabel(item, t)}
                </Text>
              </View>
            </View>
          );
        }}
      />
    </View>
  );
}

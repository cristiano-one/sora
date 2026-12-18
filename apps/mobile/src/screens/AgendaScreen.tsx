import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  Text,
  View,
} from "react-native";

import {
  ApiError,
  checkInAppointment,
  getAppointments,
  getUsers,
  updateAppointmentStatus,
  type Appointment,
  type Me,
} from "../api";
import { friendlyApiError } from "../errors";
import {
  formatDateLabel,
  formatPrice,
  formatTime,
  shiftDate,
  todayInTenant,
} from "../format";
import { useI18n } from "../I18nProvider";
import { interpolate } from "../i18n";
import { statusLabel, statusTone } from "../theme";
import { useTheme } from "../ThemeProvider";

export function AgendaScreen({
  me,
  onOpenComanda,
}: {
  me: Me;
  onOpenComanda?: (appointment: Appointment) => void;
}) {
  const { colors, ui } = useTheme();
  const { t, locale } = useI18n();
  const [date, setDate] = useState(todayInTenant());
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [collaborators, setCollaborators] = useState<Map<string, string>>(
    new Map(),
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [actionId, setActionId] = useState<string | null>(null);
  const [checkInId, setCheckInId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isManager = me.role === "OWNER" || me.role === "ADMIN";

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      try {
        const [data, users] = await Promise.all([
          getAppointments(date),
          isManager ? getUsers() : Promise.resolve([]),
        ]);
        setAppointments(data);
        setCollaborators(
          new Map(users.map((user) => [user.id, user.full_name])),
        );
        setError(null);
      } catch (err) {
        setError(
          err instanceof ApiError
            ? err.message
            : t("agenda.loadError", "Falha ao carregar agenda."),
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [date, isManager, t],
  );

  useEffect(() => {
    // Fetch ao montar/trocar de data; o loading já nasce verdadeiro.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  function changeDate(nextDate: string) {
    setLoading(true);
    setError(null);
    setDate(nextDate);
  }

  const totalLabel = useMemo(
    () =>
      interpolate(
        t("agenda.appointmentsCount", "{count} agendamento(s)"),
        { count: appointments.length },
      ),
    [appointments.length, t],
  );

  async function handleStatus(
    appointment: Appointment,
    status: "CONFIRMED" | "CANCELLED" | "COMPLETED" | "NO_SHOW",
  ) {
    setActionId(appointment.id);
    setError(null);
    try {
      await updateAppointmentStatus(appointment.id, status);
      await load();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("agenda.statusError", "Falha ao atualizar status."),
      );
    } finally {
      setActionId(null);
    }
  }

  async function handleCheckIn(appointment: Appointment) {
    setCheckInId(appointment.id);
    setError(null);
    try {
      const updated = await checkInAppointment(appointment.id);
      setAppointments((current) =>
        current.map((item) =>
          item.id === updated.id ? updated : item,
        ),
      );
    } catch (err) {
      setError(
        friendlyApiError(
          err,
          t("agenda.checkInError", "Não foi possível registrar o check-in."),
          {
            403: t(
              "agenda.checkInForbidden",
              "Você não tem permissão para fazer o check-in deste agendamento.",
            ),
            404: t(
              "agenda.checkInNotFound",
              "Agendamento não encontrado ou indisponível para check-in.",
            ),
          },
        ),
      );
    } finally {
      setCheckInId(null);
    }
  }

  return (
    <View style={ui.screen}>
      <FlatList
        contentContainerStyle={ui.scroll}
        data={appointments}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />
        }
        ListHeaderComponent={
          <View>
            <View style={ui.header}>
              <View style={{ flex: 1 }}>
                <Text style={ui.title}>{t("agenda.title", "Agenda")}</Text>
                <Text style={ui.subtitle}>
                  {formatDateLabel(date)} · {totalLabel}
                </Text>
              </View>
              <View
                style={{
                  backgroundColor: colors.primarySoft,
                  borderRadius: 999,
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                }}
              >
                <Text
                  style={{
                    color: colors.primaryText,
                    fontSize: 11,
                    fontWeight: "700",
                  }}
                >
                  {isManager
                    ? t("agenda.fullView", "Visão total")
                    : t("agenda.myAgenda", "Minha agenda")}
                </Text>
              </View>
            </View>

            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                marginBottom: 14,
              }}
            >
              <Pressable
                style={ui.buttonGhost}
                onPress={() => changeDate(shiftDate(date, -1))}
              >
                <Text style={ui.buttonGhostText}>←</Text>
              </Pressable>
              <Pressable
                style={[ui.buttonGhost, { flex: 1 }]}
                onPress={() => changeDate(todayInTenant())}
              >
                <Text style={ui.buttonGhostText}>{formatDateLabel(date)}</Text>
              </Pressable>
              <Pressable
                style={ui.buttonGhost}
                onPress={() => changeDate(shiftDate(date, 1))}
              >
                <Text style={ui.buttonGhostText}>→</Text>
              </Pressable>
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
              {t("agenda.empty", "Nenhum agendamento neste dia.")}
            </Text>
          )
        }
        renderItem={({ item }) => {
          const tone = statusTone(item.status, colors);
          const busy = actionId === item.id;
          return (
            <View style={ui.card}>
              <View style={ui.spaceBetween}>
                <View style={{ flexDirection: "row", gap: 12, flex: 1 }}>
                  <View style={{ width: 54 }}>
                    <Text
                      style={{
                        color: colors.text,
                        fontSize: 17,
                        fontWeight: "700",
                      }}
                    >
                      {formatTime(item.starts_at)}
                    </Text>
                    <Text style={{ color: colors.muted, fontSize: 11 }}>
                      {formatTime(item.ends_at)}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        color: colors.text,
                        fontSize: 14,
                        fontWeight: "700",
                      }}
                    >
                      {item.client_name}
                      {item.subscription_id ? (
                        <Text style={{ color: colors.primaryText, fontSize: 10 }}>
                          {"  "}
                          {t("agenda.subscriber", "ASSINANTE")}
                        </Text>
                      ) : null}
                    </Text>
                    <Text style={{ color: colors.muted, fontSize: 12, marginTop: 2 }}>
                      {item.service_name}
                    </Text>
                    {isManager ? (
                      <Text style={{ color: colors.muted, fontSize: 11, marginTop: 2 }}>
                        {collaborators.get(item.collaborator_id) ??
                          t("agenda.professional", "Profissional")}
                      </Text>
                    ) : null}
                    {item.deposit_amount ? (
                      <Text style={{ color: colors.warning, fontSize: 11, marginTop: 2 }}>
                        {interpolate(
                          t("agenda.deposit", "Sinal {amount}"),
                          { amount: formatPrice(item.deposit_amount) },
                        )}
                      </Text>
                    ) : null}
                    {item.checked_in_at ? (
                      <Text
                        style={{
                          color: colors.success,
                          fontSize: 11,
                          fontWeight: "700",
                          marginTop: 2,
                        }}
                      >
                        {interpolate(
                          t("agenda.arrivedAt", "Chegou às {time}"),
                          { time: formatTime(item.checked_in_at) },
                        )}
                      </Text>
                    ) : null}
                  </View>
                </View>
                <View
                  style={{
                    backgroundColor: tone.background,
                    borderRadius: 999,
                    paddingHorizontal: 9,
                    paddingVertical: 4,
                  }}
                >
                  <Text
                    style={{
                      color: tone.color,
                      fontSize: 10,
                      fontWeight: "700",
                    }}
                  >
                    {statusLabel(item.status, locale)}
                  </Text>
                </View>
              </View>

              {item.status !== "CANCELLED" &&
              item.status !== "COMPLETED" &&
              item.status !== "EXPIRED" ? (
                <View
                  style={{
                    flexDirection: "row",
                    flexWrap: "wrap",
                    gap: 8,
                    marginTop: 12,
                  }}
                >
                  {item.status !== "CONFIRMED" ? (
                    <Pressable
                      disabled={busy}
                      onPress={() => handleStatus(item, "CONFIRMED")}
                      style={[ui.buttonGhost, { borderColor: colors.success }]}
                    >
                      <Text style={[ui.buttonGhostText, { color: colors.success }]}>
                        {busy ? "..." : t("agenda.confirm", "Confirmar")}
                      </Text>
                    </Pressable>
                  ) : null}
                  {!item.checked_in_at && item.status !== "NO_SHOW" ? (
                    <Pressable
                      disabled={busy || checkInId === item.id}
                      onPress={() => void handleCheckIn(item)}
                      style={[
                        ui.buttonGhost,
                        { borderColor: colors.successBorderSoft },
                      ]}
                    >
                      <Text style={[ui.buttonGhostText, { color: colors.success }]}>
                        {checkInId === item.id
                          ? t("agenda.checkingIn", "Check-in…")
                          : t("agenda.checkIn", "Check-in")}
                      </Text>
                    </Pressable>
                  ) : null}
                  {isManager && onOpenComanda ? (
                    <Pressable
                      disabled={busy || checkInId === item.id}
                      onPress={() => onOpenComanda(item)}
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
                        {t("agenda.comanda", "Comanda")}
                      </Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    disabled={busy}
                    onPress={() => handleStatus(item, "COMPLETED")}
                    style={ui.buttonGhost}
                  >
                    <Text style={ui.buttonGhostText}>
                      {t("agenda.complete", "Concluir")}
                    </Text>
                  </Pressable>
                  <Pressable
                    disabled={busy}
                    onPress={() => handleStatus(item, "CANCELLED")}
                    style={[ui.buttonGhost, { borderColor: colors.dangerBorder }]}
                  >
                    <Text style={[ui.buttonGhostText, { color: colors.danger }]}>
                      {t("agenda.cancel", "Cancelar")}
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          );
        }}
      />
    </View>
  );
}

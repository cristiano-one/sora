/**
 * Minimiza PII na tela pública/TV da sala de espera.
 * Exibe apenas primeiro nome + inicial do sobrenome (ex.: "Maria S.").
 */
export function maskWaitingRoomName(fullName: string): string {
  const parts = fullName
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "Cliente";
  const first = parts[0];
  if (parts.length === 1) return first;
  const lastInitial = parts[parts.length - 1][0]?.toUpperCase() ?? "";
  return lastInitial ? `${first} ${lastInitial}.` : first;
}

export const WAITING_ROOM_SERVICE_LABEL = "Atendimento";

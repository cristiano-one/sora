type ErrorLike = {
  status?: unknown;
  message?: unknown;
};

export function getErrorStatus(error: unknown): number | null {
  if (typeof error !== "object" || error === null) return null;
  const status = (error as ErrorLike).status;
  return typeof status === "number" ? status : null;
}

export function getErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === "object" && error !== null) {
    const message = (error as ErrorLike).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return fallback;
}

export function friendlyApiError(
  error: unknown,
  fallback: string,
  overrides: Partial<Record<number, string>> = {},
): string {
  const status = getErrorStatus(error);
  if (status !== null && overrides[status]) return overrides[status];
  return getErrorMessage(error, fallback);
}

export function isForbiddenError(error: unknown): boolean {
  return getErrorStatus(error) === 403;
}

export function checkInErrorMessage(error: unknown): string {
  return friendlyApiError(error, "Não foi possível registrar o check-in.", {
    403: "Você não tem permissão para fazer o check-in deste agendamento.",
    404: "Agendamento não encontrado ou indisponível para check-in.",
  });
}

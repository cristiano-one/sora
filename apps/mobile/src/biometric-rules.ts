export const BIOMETRIC_ENABLED_STORAGE_KEY = "sora_biometric_enabled";

export const BIOMETRIC_TYPES = {
  FINGERPRINT: 1,
  FACIAL_RECOGNITION: 2,
  IRIS: 3,
} as const;

export function biometricTypeLabel(types: number[]): string {
  if (types.includes(BIOMETRIC_TYPES.FACIAL_RECOGNITION)) return "Face ID";
  if (types.includes(BIOMETRIC_TYPES.FINGERPRINT)) return "Impressão digital";
  if (types.includes(BIOMETRIC_TYPES.IRIS)) return "Íris";
  return "Biometria";
}

export function shouldLockSessionForBiometrics(state: {
  hasTokens: boolean;
  enabled: boolean;
  available: boolean;
  enrolled: boolean;
}): boolean {
  // Fail-closed: se a preferência está ativa e existe sessão salva, o app
  // bloqueia mesmo que a biometria tenha sido removida/desabilitada depois.
  // A tela de bloqueio oferece o fallback "Entrar com senha".
  return state.hasTokens && state.enabled;
}

export function biometricAuthErrorMessage(code?: string): string {
  if (code === "user_cancel" || code === "app_cancel" || code === "system_cancel") {
    return "Desbloqueio por biometria cancelado.";
  }
  if (code === "lockout") {
    return "Biometria bloqueada temporariamente. Use a senha para entrar.";
  }
  if (code === "not_enrolled" || code === "not_available") {
    return "Biometria indisponível neste aparelho. Use a senha para entrar.";
  }
  return "Não foi possível validar a biometria. Tente novamente ou use a senha.";
}

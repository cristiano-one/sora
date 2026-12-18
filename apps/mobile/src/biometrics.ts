import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";

import {
  BIOMETRIC_ENABLED_STORAGE_KEY,
  biometricAuthErrorMessage,
  biometricTypeLabel,
  shouldLockSessionForBiometrics,
} from "./biometric-rules";

export type BiometricStatus = {
  available: boolean;
  enrolled: boolean;
  enabled: boolean;
  label: string;
};

export async function getBiometricPreference(): Promise<boolean> {
  try {
    const stored = await SecureStore.getItemAsync(
      BIOMETRIC_ENABLED_STORAGE_KEY,
    );
    return stored === "true";
  } catch {
    // Fail-closed: se não conseguimos ler a preferência, assumimos ativa.
    // Sem tokens salvos isso não bloqueia o login; com tokens, exige senha.
    return true;
  }
}

export async function setBiometricPreference(enabled: boolean): Promise<boolean> {
  try {
    await SecureStore.setItemAsync(
      BIOMETRIC_ENABLED_STORAGE_KEY,
      enabled ? "true" : "false",
    );
    return true;
  } catch {
    return false;
  }
}

export async function getBiometricStatus(): Promise<BiometricStatus> {
  const enabled = await getBiometricPreference();
  try {
    const [hasHardware, enrolled, types] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
      LocalAuthentication.supportedAuthenticationTypesAsync(),
    ]);
    return {
      available: hasHardware && enrolled,
      enrolled,
      enabled,
      label: biometricTypeLabel(types as number[]),
    };
  } catch {
    return {
      available: false,
      enrolled: false,
      enabled,
      label: "Biometria",
    };
  }
}

export async function shouldLockSessionWithBiometrics(
  hasTokens: boolean,
): Promise<BiometricStatus & { locked: boolean }> {
  const status = await getBiometricStatus();
  return {
    ...status,
    locked: shouldLockSessionForBiometrics({
      hasTokens,
      enabled: status.enabled,
      available: status.available,
      enrolled: status.enrolled,
    }),
  };
}

export async function authenticateWithBiometrics(
  promptMessage: string,
): Promise<{ success: boolean; error?: string }> {
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage,
      cancelLabel: "Usar senha",
      fallbackLabel: "Usar senha",
      disableDeviceFallback: false,
    });
    if (result.success) return { success: true };
    return { success: false, error: result.error };
  } catch {
    return { success: false, error: "unknown" };
  }
}

export async function enableBiometricUnlock(): Promise<{
  ok: boolean;
  message?: string;
}> {
  const status = await getBiometricStatus();
  if (!status.available) {
    return {
      ok: false,
      message:
        "Biometria indisponível: cadastre uma digital ou reconhecimento facial no aparelho.",
    };
  }
  const result = await authenticateWithBiometrics(
    "Ativar desbloqueio por biometria na Sora Studio",
  );
  if (!result.success) {
    return {
      ok: false,
      message: biometricAuthErrorMessage(result.error),
    };
  }
  const saved = await setBiometricPreference(true);
  if (!saved) {
    return {
      ok: false,
      message:
        "Não foi possível salvar a preferência de biometria no aparelho.",
    };
  }
  return { ok: true };
}

export async function disableBiometricUnlock(): Promise<void> {
  await setBiometricPreference(false);
}

export { biometricAuthErrorMessage };

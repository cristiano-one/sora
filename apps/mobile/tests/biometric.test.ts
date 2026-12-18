import { describe, expect, it } from "vitest";

import {
  BIOMETRIC_ENABLED_STORAGE_KEY,
  biometricAuthErrorMessage,
  biometricTypeLabel,
  shouldLockSessionForBiometrics,
} from "../src/biometric-rules";

describe("biometric rules", () => {
  it("identifica o tipo de biometria disponível", () => {
    expect(biometricTypeLabel([1])).toBe("Impressão digital");
    expect(biometricTypeLabel([2])).toBe("Face ID");
    expect(biometricTypeLabel([1, 2])).toBe("Face ID");
    expect(biometricTypeLabel([3])).toBe("Íris");
    expect(biometricTypeLabel([])).toBe("Biometria");
    expect(BIOMETRIC_ENABLED_STORAGE_KEY).toBe("sora_biometric_enabled");
  });

  it("bloqueia sessão com tokens e preferência ativa mesmo sem biometria disponível", () => {
    const base = {
      hasTokens: true,
      enabled: true,
      available: true,
      enrolled: true,
    };
    expect(shouldLockSessionForBiometrics(base)).toBe(true);
    expect(shouldLockSessionForBiometrics({ ...base, hasTokens: false })).toBe(
      false,
    );
    expect(shouldLockSessionForBiometrics({ ...base, enabled: false })).toBe(
      false,
    );
    expect(shouldLockSessionForBiometrics({ ...base, available: false })).toBe(
      true,
    );
    expect(shouldLockSessionForBiometrics({ ...base, enrolled: false })).toBe(
      true,
    );
  });

  it("traduz erros de autenticação com fallback para senha", () => {
    expect(biometricAuthErrorMessage("user_cancel")).toContain("cancelado");
    expect(biometricAuthErrorMessage("lockout")).toContain("senha");
    expect(biometricAuthErrorMessage("not_enrolled")).toContain("senha");
    expect(biometricAuthErrorMessage("unknown")).toContain("senha");
  });
});

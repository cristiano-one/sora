import { describe, expect, it } from "vitest";

import {
  checkInErrorMessage,
  friendlyApiError,
  getErrorStatus,
  isForbiddenError,
} from "../src/errors";

describe("friendly API errors", () => {
  it("lê status e mensagem sem depender da classe ApiError", () => {
    const error = { status: 403, message: "Acesso negado" };
    expect(getErrorStatus(error)).toBe(403);
    expect(isForbiddenError(error)).toBe(true);
    expect(getErrorStatus(new Error("falha"))).toBeNull();
    expect(friendlyApiError(error, "fallback")).toBe("Acesso negado");
    expect(
      friendlyApiError(error, "fallback", {
        403: "Restrito ao proprietário.",
      }),
    ).toBe("Restrito ao proprietário.");
    expect(friendlyApiError(new Error("rede"), "fallback")).toBe("rede");
    expect(friendlyApiError(null, "fallback")).toBe("fallback");
  });

  it("traduz 403/404 do check-in", () => {
    expect(checkInErrorMessage({ status: 403 })).toContain("permissão");
    expect(checkInErrorMessage({ status: 404 })).toContain("não encontrado");
    expect(checkInErrorMessage({ status: 500, message: "erro" })).toBe("erro");
  });
});

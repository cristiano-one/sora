import { afterEach, describe, expect, it, vi } from "vitest";

import { getFinancialAccountOptions } from "../src/api";

const mocks = vi.hoisted(() => ({
  getAccessToken: vi.fn(async () => "access-token"),
}));

vi.mock("expo-file-system", () => ({
  File: class MockFile {
    type = "audio/m4a";
    bytes() {
      return Promise.resolve(new Uint8Array());
    }
  },
}));
vi.mock("react-native", () => ({
  Platform: { OS: "android" },
}));
vi.mock("../src/auth", () => ({
  clearTokens: vi.fn(async () => undefined),
  getAccessToken: mocks.getAccessToken,
  getRefreshToken: vi.fn(async () => null),
  saveTokens: vi.fn(async () => undefined),
}));

describe("client de API financeiro", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    mocks.getAccessToken.mockClear();
  });

  it("busca opções de contas para lançamentos", async () => {
    const options = [
      { id: "acc-1", name: "Caixa", type: "CASH", is_active: true },
      { id: "acc-2", name: "Banco", type: "BANK", is_active: false },
    ];
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => options,
    }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getFinancialAccountOptions()).resolves.toEqual(options);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toContain("/api/v1/finance/accounts/options");
    expect((init.headers as Headers).get("Authorization")).toBe(
      "Bearer access-token",
    );
  });
});

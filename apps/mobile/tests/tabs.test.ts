import { describe, expect, it } from "vitest";

import type { Me } from "../src/api";
import {
  canAccessAutomations,
  canAccessFinance,
  canAccessSales,
  canAccessTeam,
  getVisibleTabs,
} from "../src/tabs";

function user(overrides: Partial<Me>): Me {
  return {
    id: "u1",
    tenant_id: "t1",
    email: "u@example.com",
    full_name: "User",
    role: "COLLABORATOR",
    business_profile: "AESTHETICS",
    can_manage_ai_inbox: false,
    ...overrides,
  };
}

describe("RBAC de abas", () => {
  it("libera comanda, caixa e automações para gestor/admin", () => {
    expect(canAccessSales(user({ role: "OWNER" }))).toBe(true);
    expect(canAccessSales(user({ role: "ADMIN" }))).toBe(true);
    expect(canAccessSales(user({}))).toBe(false);

    expect(canAccessAutomations(user({ role: "OWNER" }))).toBe(true);
    expect(canAccessAutomations(user({ role: "ADMIN" }))).toBe(true);
    expect(canAccessAutomations(user({}))).toBe(false);

    expect(canAccessFinance(user({ role: "OWNER" }))).toBe(true);
    expect(canAccessFinance(user({ role: "ADMIN" }))).toBe(true);
    expect(canAccessFinance(user({ role: "COLLABORATOR" }))).toBe(false);

    expect(canAccessTeam(user({ role: "ADMIN" }))).toBe(true);
    expect(canAccessTeam(user({}))).toBe(false);
  });

  it("monta as abas do owner com financeiro, comanda e automações", () => {
    const keys = getVisibleTabs(user({ role: "OWNER" })).map((tab) => tab.key);
    expect(keys).toEqual([
      "home",
      "command",
      "agenda",
      "inbox",
      "comanda",
      "finance",
      "automations",
      "clients",
      "team",
      "profile",
    ]);
  });

  it("inclui financeiro para admin mantendo comanda e automações", () => {
    const keys = getVisibleTabs(user({ role: "ADMIN" })).map((tab) => tab.key);
    expect(keys).toContain("comanda");
    expect(keys).toContain("finance");
    expect(keys).toContain("automations");
    expect(keys).toContain("team");
  });

  it("respeita permissão de inbox para colaborador", () => {
    const withoutInbox = getVisibleTabs(user({})).map((tab) => tab.key);
    expect(withoutInbox).not.toContain("inbox");
    expect(withoutInbox).not.toContain("comanda");
    expect(withoutInbox).not.toContain("automations");
    expect(withoutInbox).not.toContain("finance");
    expect(withoutInbox).not.toContain("team");

    const withInbox = getVisibleTabs(
      user({ can_manage_ai_inbox: true }),
    ).map((tab) => tab.key);
    expect(withInbox).toContain("inbox");
    expect(withInbox).not.toContain("comanda");
    expect(withInbox).not.toContain("finance");
  });
});

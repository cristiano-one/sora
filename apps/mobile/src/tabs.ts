import type { Me } from "./api";
import { canAccessInbox } from "./inbox";

export type Tab =
  | "home"
  | "command"
  | "agenda"
  | "inbox"
  | "comanda"
  | "finance"
  | "automations"
  | "clients"
  | "team"
  | "profile";

export type AppTab = {
  key: Tab;
  label: string;
  icon: string;
  wide?: boolean;
};

export function isManagerRole(role: Me["role"]): boolean {
  return role === "OWNER" || role === "ADMIN";
}

export function canAccessSales(me: Pick<Me, "role">): boolean {
  return isManagerRole(me.role);
}

export function canAccessFinance(me: Pick<Me, "role">): boolean {
  return isManagerRole(me.role);
}

export function canAccessAutomations(me: Pick<Me, "role">): boolean {
  return isManagerRole(me.role);
}

export function canAccessTeam(me: Pick<Me, "role">): boolean {
  return isManagerRole(me.role);
}

export function getVisibleTabs(me: Me): AppTab[] {
  const tabs: AppTab[] = [
    { key: "home", label: "Início", icon: "⌂" },
    { key: "command", label: "Comando", icon: "✦" },
    { key: "agenda", label: "Agenda", icon: "▤" },
  ];
  if (canAccessInbox(me)) {
    tabs.push({
      key: "inbox",
      label: "Atendimento",
      icon: "✉",
      wide: true,
    });
  }
  if (canAccessSales(me)) {
    tabs.push({ key: "comanda", label: "Comanda", icon: "▣" });
  }
  if (canAccessFinance(me)) {
    tabs.push({ key: "finance", label: "Caixa", icon: "◫" });
  }
  if (canAccessAutomations(me)) {
    tabs.push({ key: "automations", label: "Automações", icon: "⟳", wide: true });
  }
  tabs.push({ key: "clients", label: "Clientes", icon: "◎" });
  if (canAccessTeam(me)) {
    tabs.push({ key: "team", label: "Equipe", icon: "◈" });
  }
  tabs.push({ key: "profile", label: "Perfil", icon: "◉" });
  return tabs;
}

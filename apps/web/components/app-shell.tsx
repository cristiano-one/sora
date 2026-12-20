"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";

import {
  ApiError,
  getMe,
  getTenantAppearance,
  getTenantSettings,
  logout,
  type Me,
} from "@/lib/api";
import { buildThemeVariables } from "@/lib/theme";
import { useTheme } from "@/components/theme-provider";
import { useI18n } from "@/components/i18n-provider";
import { InfoHint } from "@/components/info-hint";

const ROLE_LABEL: Record<string, string> = {
  OWNER: "Dono / Gestor",
  ADMIN: "Administrador",
  COLLABORATOR: "Colaborador",
};

const SECTION_KEYS: Record<string, string> = {
  "Visão geral": "nav.section.overview",
  Operação: "nav.section.operation",
  Gestão: "nav.section.management",
};

function navKey(href: string): string {
  return `nav.${href.replace(/^\//, "").replaceAll("/", ".")}`;
}

function navHintKey(href: string): string {
  return `navHint.${href.replace(/^\//, "").replaceAll("/", ".")}`;
}

const SECTIONS = [
  {
    label: "Visão geral",
    items: [{ href: "/dashboard", label: "Painel", icon: "◫", manager: false }],
  },
  {
    label: "Operação",
    items: [
      { href: "/agenda", label: "Agenda", icon: "▤", manager: false },
      { href: "/clientes", label: "Clientes", icon: "◎", manager: false },
      {
        href: "/minha-comissao",
        label: "Minha comissão",
        icon: "％",
        manager: false,
        hint: "Mostra somente as suas próprias comissões e histórico de produção.",
      },
      {
        href: "/comandas",
        label: "Comandas",
        icon: "▣",
        manager: true,
        hint: "Cobra serviços, produtos e créditos. Ao fechar, gera lançamento no caixa, DRE e comissão.",
      },
      {
        href: "/sala-de-espera",
        label: "Sala de espera (TV)",
        icon: "▤",
        manager: false,
        inbox: true,
        hint: "Painel para TV com check-ins do dia, nomes abreviados e sem detalhes clínicos do procedimento.",
      },
      {
        href: "/pagamentos",
        label: "Sinais Pix",
        icon: "◈",
        manager: true,
        hint: "Conferência manual de sinais Pix pendentes enquanto o gateway automático não está conectado.",
      },
    ],
  },
  {
    label: "Gestão",
    items: [
      {
        href: "/catalogo",
        label: "Catálogo",
        icon: "◇",
        manager: true,
        children: [
          { href: "/catalogo/servicos", label: "Serviços" },
          { href: "/catalogo/pacotes", label: "Pacotes" },
        ],
      },
      {
        href: "/estoque",
        label: "Produtos & estoque",
        icon: "▦",
        manager: true,
        hint: "Produtos vendáveis e insumos com preço de venda, custo, margem e extrato de movimentações auditado.",
      },
      {
        href: "/equipe",
        label: "Equipe",
        icon: "◈",
        manager: true,
        hint: "Usuários, papéis (Dono/Admin/Colaborador), permissão de inbox IA e vínculo trabalhista.",
      },
      {
        href: "/comissoes",
        label: "Regras de comissão",
        icon: "％",
        manager: true,
        hint: "Define percentual e base por profissional e item. A regra mais específica vence; níveis não somam.",
      },
      {
        href: "/assinaturas",
        label: "Assinaturas",
        icon: "☆",
        manager: true,
        hint: "Planos recorrentes, assinantes, cotas de uso por ciclo e contratação pelo link público.",
        children: [
          { href: "/assinaturas/assinantes", label: "Assinantes" },
          { href: "/assinaturas/planos", label: "Planos" },
          { href: "/assinaturas/contratar", label: "Contratar para cliente" },
          { href: "/assinaturas/novo-plano", label: "Novo plano" },
        ],
      },
      {
        href: "/financeiro",
        label: "Financeiro",
        icon: "◭",
        manager: true,
        hint: "Operação financeira para Dono e Administrador: lançamentos, comissões e vendas. Fluxo de caixa, DRE, contas, folha, repasses e dízimo são exclusivos do Dono.",
        children: [
          {
            href: "/financeiro/fluxo-caixa",
            label: "Fluxo de caixa",
            ownerOnly: true,
            hint: "Entradas e saídas efetivamente realizadas no período (regime de caixa).",
          },
          {
            href: "/financeiro/dre",
            label: "DRE",
            ownerOnly: true,
            hint: "Lucro líquido por competência: receitas, deduções, custos, despesas e resultado.",
          },
          {
            href: "/financeiro/lancamentos",
            label: "Lançamentos",
            hint: "Despesas e receitas manuais classificados por categoria e status de pagamento.",
          },
          {
            href: "/financeiro/contas",
            label: "Contas e caixa",
            ownerOnly: true,
            hint: "Saldo atual por banco, caixa físico e gaveta; exclusivo do Dono.",
          },
          {
            href: "/financeiro/comissoes",
            label: "Comissões",
            hint: "Comissões apuradas por colaborador no período, conforme regras e atendimentos concluídos.",
          },
          {
            href: "/financeiro/folha",
            label: "Folha & pró-labore",
            ownerOnly: true,
            hint: "Salários, adiantamentos, pró-labore e repasses; pagamentos geram despesa no caixa.",
          },
          {
            href: "/financeiro/repasses",
            label: "Repasses de parceiros",
            ownerOnly: true,
            hint: "Prestação de contas de parceiros e MEI: comissões apuradas, repasses pagos/pendentes, saldo e download CSV; exclusivo do Dono.",
          },
          {
            href: "/financeiro/dizimo",
            label: "Dízimo & oferta",
            ownerOnly: true,
            titheOnly: true,
            hint: "Provisão e entregas de dízimo/oferta; só aparece quando habilitado nas configurações.",
          },
          {
            href: "/financeiro/vendas",
            label: "Vendas",
            hint: "Valor líquido por atendimento concluído, após taxas, custos e créditos.",
          },
        ],
      },
      {
        href: "/sora-ia",
        label: "SORA IA",
        icon: "✦",
        manager: true,
        hint: "Central de conversas WhatsApp, aprovações humanas, persona do agente e comandos internos.",
      },
      {
        href: "/configuracoes",
        label: "Configurações",
        icon: "⚙",
        manager: true,
        hint: "Aparência, regras de agenda/score, IA, WhatsApp, financeiro, automações e LGPD.",
        children: [
          {
            href: "/configuracoes/aparencia",
            label: "Aparência",
            hint: "Tema claro/escuro/sistema e cor primária aplicada ao painel e ao link público.",
          },
          {
            href: "/configuracoes/agenda",
            label: "Agenda & score",
            hint: "Score mínimo e valor de sinal exigido para clientes com histórico de risco.",
          },
          {
            href: "/configuracoes/agente",
            label: "Agente SORA IA",
            hint: "Provedor, modelo, chave de IA e persona do atendente. Credenciais só o Dono altera.",
          },
          {
            href: "/configuracoes/whatsapp",
            label: "WhatsApp",
            whatsappOnly: true,
            hint: "Conexão Tech Provider/Embedded Signup por clínica. Produção exige app aprovado na Meta.",
          },
          {
            href: "/configuracoes/financeiro",
            label: "Financeiro",
            hint: "Dízimo, oferta e dados fiscais/NFS-e da clínica.",
          },
          {
            href: "/configuracoes/automacoes",
            label: "Automações",
            hint: "Réguas de mensagens automáticas e crédito de aniversário (opt-in LGPD é respeitado).",
          },
          {
            href: "/configuracoes/dados",
            label: "Dados & LGPD",
            hint: "Portabilidade/exportação completa (exclusiva do Dono) e dados do perfil do negócio.",
          },
        ],
      },
    ],
  },
];

export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { resolvedTheme } = useTheme();
  const { t } = useI18n();
  const [me, setMe] = useState<Me | null>(null);
  const [theme, setTheme] = useState("#4f46e5");
  const [titheEnabled, setTitheEnabled] = useState(false);
  const [openMenus, setOpenMenus] = useState<Record<string, boolean>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoadError(null);
    getMe()
      .then((data) => {
        if (!active) return;
        setMe(data);
        if (data.role === "OWNER" || data.role === "ADMIN") {
          getTenantSettings()
            .then((settings) => {
              if (active) {
                setTheme(settings.theme_primary_color);
                setTitheEnabled(settings.enable_tithe_and_offering);
              }
            })
            .catch(() => {
              // Tema é opcional; mantém o padrão.
            });
        } else {
          getTenantAppearance()
            .then((appearance) => {
              if (active) setTheme(appearance.theme_primary_color);
            })
            .catch(() => {
              // Tema é opcional; mantém o padrão.
            });
        }
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          router.replace("/login");
          return;
        }
        setLoadError(
          err instanceof ApiError
            ? err.message
            : "Não foi possível carregar sua sessão. Verifique a conexão.",
        );
      });
    return () => {
      active = false;
    };
  }, [router, reloadKey]);

  useEffect(() => {
    function handleTheme(event: Event) {
      const color = (event as CustomEvent<string>).detail;
      if (color) setTheme(color);
    }
    window.addEventListener("sora-theme", handleTheme);
    return () => window.removeEventListener("sora-theme", handleTheme);
  }, []);

  async function handleLogout() {
    try {
      await logout();
    } finally {
      router.replace("/login");
    }
  }

  if (!me) {
    return (
      <main className="shell">
        <div className="card">
          {loadError ? (
            <>
              <p className="subtitle">{loadError}</p>
              <button
                className="button"
                type="button"
                onClick={() => setReloadKey((current) => current + 1)}
              >
                Tentar novamente
              </button>
            </>
          ) : (
            <p className="subtitle">Carregando painel…</p>
          )}
        </div>
      </main>
    );
  }

  const isManager = me.role === "OWNER" || me.role === "ADMIN";
  const isOwner = me.role === "OWNER";
  const whatsappEnabled = me.whatsapp_enabled;
  const style = buildThemeVariables(theme, resolvedTheme) as CSSProperties;

  return (
    <div className="app-shell" style={style}>
      <aside className="sidebar">
        <Link className="sidebar-brand" href="/dashboard">
          <span className="brand-mark">S</span>
          <span>
            <strong>Sora Studio</strong>
            <small>{t("app.tagline")}</small>
          </span>
        </Link>

        <nav className="sidebar-nav">
          {SECTIONS.map((section) => {
            const items = section.items.filter(
              (item) =>
                (!item.manager || isManager) &&
                (!("ownerOnly" in item) || !item.ownerOnly || isOwner) &&
                (!("inbox" in item) ||
                  !item.inbox ||
                  isManager ||
                  me.can_manage_ai_inbox),
            );
            if (items.length === 0) return null;
            return (
              <div className="sidebar-section" key={section.label}>
                <span className="sidebar-label">
                  {t(SECTION_KEYS[section.label] ?? "", undefined, section.label)}
                </span>
                {items.map((item) => {
                  const children = "children" in item ? item.children : null;
                  const itemLabel = t(
                    navKey(item.href),
                    undefined,
                    item.label,
                  );
                  const rawItemHint =
                    "hint" in item && typeof item.hint === "string"
                      ? item.hint
                      : undefined;
                  const itemHint = rawItemHint
                    ? t(navHintKey(item.href), undefined, rawItemHint)
                    : undefined;
                  if (children) {
                    const isOpen =
                      openMenus[item.href] ??
                      pathname.startsWith(`${item.href}/`);
                    return (
                      <div className="sidebar-group" key={item.href}>
                        <div className="sidebar-row">
                          <button
                            className={`sidebar-link sidebar-link-button ${
                              pathname.startsWith(item.href) ? "active" : ""
                            }`}
                            type="button"
                            onClick={() =>
                              setOpenMenus((current) => ({
                                ...current,
                                [item.href]: !isOpen,
                              }))
                            }
                          >
                            <span className="sidebar-icon">{item.icon}</span>
                            {itemLabel}
                            <span
                              className={`sidebar-chevron ${
                                isOpen ? "open" : ""
                              }`}
                            >
                              ⌄
                            </span>
                          </button>
                          {itemHint ? (
                            <InfoHint
                              text={itemHint}
                              side="right"
                              align="start"
                              label={`Info: ${itemLabel}`}
                            />
                          ) : null}
                        </div>
                        {isOpen ? (
                          <div className="sidebar-submenu">
                            {children
                              .filter(
                                (child) =>
                                  (!("ownerOnly" in child) ||
                                    !child.ownerOnly ||
                                    isOwner) &&
                                  (!("titheOnly" in child) ||
                                    !child.titheOnly ||
                                    titheEnabled) &&
                                  (!("whatsappOnly" in child) ||
                                    !child.whatsappOnly ||
                                    whatsappEnabled),
                              )
                              .map((child) => {
                                const rawChildHint =
                                  "hint" in child &&
                                  typeof child.hint === "string"
                                    ? child.hint
                                    : undefined;
                                const childHint = rawChildHint
                                  ? t(
                                      navHintKey(child.href),
                                      undefined,
                                      rawChildHint,
                                    )
                                  : undefined;
                                const childLabel = t(
                                  navKey(child.href),
                                  undefined,
                                  child.label,
                                );
                                return (
                                  <div
                                    className="sidebar-subrow"
                                    key={child.href}
                                  >
                                    <Link
                                      className={`sidebar-sublink ${
                                        pathname === child.href ? "active" : ""
                                      }`}
                                      href={child.href}
                                    >
                                      {childLabel}
                                    </Link>
                                    {childHint ? (
                                      <InfoHint
                                        text={childHint}
                                        side="right"
                                        align="start"
                                        label={`Info: ${childLabel}`}
                                      />
                                    ) : null}
                                  </div>
                                );
                              })}
                          </div>
                        ) : null}
                      </div>
                    );
                  }
                  return (
                    <div className="sidebar-row" key={item.href}>
                      <Link
                        className={`sidebar-link ${
                          pathname === item.href ? "active" : ""
                        }`}
                        href={item.href}
                      >
                        <span className="sidebar-icon">{item.icon}</span>
                        {itemLabel}
                      </Link>
                      {itemHint ? (
                        <InfoHint
                          text={itemHint}
                          side="right"
                          align="start"
                          label={`Info: ${itemLabel}`}
                        />
                      ) : null}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-user">
            <strong>{me.full_name}</strong>
            <span>
              {t(`role.${me.role}`, undefined, ROLE_LABEL[me.role] ?? me.role)}
            </span>
          </div>
          <button
            className="sidebar-logout"
            type="button"
            onClick={handleLogout}
          >
            {t("nav.logout")}
          </button>
        </div>
      </aside>

      <main className="app-main">{children}</main>
    </div>
  );
}

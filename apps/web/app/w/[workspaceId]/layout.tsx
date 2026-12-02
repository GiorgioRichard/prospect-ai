import { pageSchema, workspaceSchema } from "@prospect-ai/contracts";
import { cookies, headers } from "next/headers";
import Link from "next/link";
import type { ReactNode } from "react";
import { signOut } from "@/app/actions";
import { Icon, type IconName } from "@/components/icons/icon";
import { PointerEffects } from "@/components/motion/pointer-effects";
import { CommandMenu, type CommandItem } from "@/components/shell/command-menu";
import { Hotkeys } from "@/components/shell/hotkeys";
import { MobileNav } from "@/components/shell/mobile-nav";
import { NavLink } from "@/components/shell/nav-link";
import { PageTransition, SidebarToggle } from "@/components/shell/sidebar-toggle";
import { ThemeToggle } from "@/components/theme-toggle";
import { loadAppearance, workspaceStylesheet } from "@/lib/appearance";
import { ROLE_LABELS } from "@/lib/member-permissions";
import { SIDEBAR_COOKIE } from "@/lib/sidebar";
import { THEME_COOKIE, parseThemePreference } from "@/lib/theme";
import { loadWorkspace } from "@/lib/workspace";

interface NavItem {
  readonly path: string;
  readonly label: string;
  readonly icon: IconName;
}

/**
 * Menu agrupado por tarefa (Hick/Miller: no máximo 5 itens por grupo; docs/DESIGN-SYSTEM.md).
 * Configurações é um item só, com abas na página.
 */
const NAV_GROUPS: ReadonlyArray<{ readonly title: string; readonly items: readonly NavItem[] }> = [
  {
    title: "Prospecção",
    items: [
      { path: "", label: "Visão geral", icon: "home" },
      { path: "/radar", label: "Radar", icon: "radar" },
      { path: "/search", label: "Buscar empresas", icon: "search" },
      { path: "/leads", label: "Leads", icon: "leads" },
      { path: "/pipeline", label: "Pipeline", icon: "pipeline" },
    ],
  },
  {
    title: "Contato",
    items: [
      { path: "/messages", label: "Mensagens", icon: "messages" },
      { path: "/diagnostics", label: "Diagnósticos", icon: "diagnostics" },
    ],
  },
  {
    title: "Qualidade",
    items: [
      { path: "/evidences", label: "Revisão de evidências", icon: "review" },
      { path: "/pilot", label: "Piloto", icon: "pilot" },
    ],
  },
];

/** Ações rápidas da paleta de comandos (⌘K), além das telas do menu. */
const QUICK_ACTIONS: ReadonlyArray<{ path: string; label: string; icon: IconName; keywords: string }> = [
  { path: "/search", label: "Buscar novas empresas", icon: "search", keywords: "prospectar osm mapa" },
  { path: "/leads/import", label: "Importar CSV", icon: "upload", keywords: "planilha lista" },
  { path: "/radar", label: "Gerar radar desta semana", icon: "radar", keywords: "prioridade score" },
  { path: "/messages/templates", label: "Criar template de mensagem", icon: "messages", keywords: "whatsapp email texto" },
  { path: "/settings/profiles/new", label: "Novo perfil comercial", icon: "profiles", keywords: "servicos nichos cidades" },
  { path: "/settings/appearance", label: "Cores e aparência", icon: "appearance", keywords: "tema cor marca" },
  { path: "/support", label: "Passo a passo de uso", icon: "help", keywords: "ajuda suporte tutorial" },
];

function initials(name: string): string {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "");
  return letters.join("") || "W";
}

/** Some no menu recolhido (só desktop; a gaveta do celular sempre mostra tudo). */
const HIDE_COLLAPSED = "lg:group-data-[sidebar=collapsed]/shell:hidden";

export default async function WorkspaceLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const { workspace, email, api } = await loadWorkspace(workspaceId);
  const [list, appearance, cookieStore, headerStore] = await Promise.all([
    api.get("/v1/workspaces?limit=100", pageSchema(workspaceSchema)),
    loadAppearance(workspace.id),
    cookies(),
    headers(),
  ]);
  const others = list.ok ? list.data.items.filter((w) => w.id !== workspace.id) : [];
  const base = `/w/${workspace.id}`;
  const theme = parseThemePreference(cookieStore.get(THEME_COOKIE)?.value);
  const collapsed = cookieStore.get(SIDEBAR_COOKIE)?.value === "collapsed";
  const stylesheet = workspaceStylesheet(appearance);
  const nonce = headerStore.get("x-nonce") ?? undefined;
  const userInitial = (email?.[0] ?? "?").toUpperCase();

  const commands: CommandItem[] = [
    ...NAV_GROUPS.flatMap((g) =>
      g.items.map((item) => ({
        id: `nav-${item.path || "home"}`,
        label: item.label,
        group: "Ir para",
        icon: item.icon,
        href: `${base}${item.path}`,
        keywords: g.title,
      })),
    ),
    { id: "nav-settings", label: "Configurações", group: "Ir para", icon: "settings", href: `${base}/settings`, keywords: "membros perfis supressão" },
    ...QUICK_ACTIONS.map((a) => ({
      id: `act-${a.path}`,
      label: a.label,
      group: "Ações",
      icon: a.icon,
      href: `${base}${a.path}`,
      keywords: a.keywords,
    })),
    { id: "act-theme", label: "Alternar tema claro/escuro", group: "Ações", icon: "moon", action: "toggle-theme", keywords: "dark light escuro" },
  ];

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 px-4 pt-4 pb-3 lg:group-data-[sidebar=collapsed]/shell:justify-center lg:group-data-[sidebar=collapsed]/shell:px-0">
        <span
          aria-hidden
          className="relative inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-primary-hover text-primary-text shadow-[inset_0_1px_0_rgb(255_255_255/0.25),0_4px_12px_-2px_var(--color-primary-ring)]"
        >
          <Icon name="radar" size={18} />
        </span>
        <span className={`text-[0.95rem] font-semibold tracking-tight ${HIDE_COLLAPSED}`}>Prospect AI</span>
      </div>

      <div className="px-3">
        <details className="group/ws rounded-xl border border-border bg-surface shadow-[var(--shadow-card)] transition-colors hover:border-border-strong">
          <summary
            data-tip={workspace.name}
            className="flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-xl px-2.5 py-2 lg:group-data-[sidebar=collapsed]/shell:justify-center lg:group-data-[sidebar=collapsed]/shell:px-0"
          >
            <span
              aria-hidden
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-xs font-semibold text-primary"
            >
              {initials(workspace.name)}
            </span>
            <span className={`min-w-0 flex-1 ${HIDE_COLLAPSED}`}>
              <span className="block truncate text-sm font-medium" title={workspace.name}>
                {workspace.name}
              </span>
              <span className="block text-xs text-muted">{ROLE_LABELS[workspace.role]}</span>
            </span>
            <Icon
              name="chevronDown"
              size={16}
              className={`text-muted transition-transform group-open/ws:rotate-180 ${HIDE_COLLAPSED}`}
            />
            <span className="sr-only">Trocar workspace</span>
          </summary>
          <ul className="pop flex flex-col gap-0.5 border-t border-border p-1.5">
            {others.map((w) => (
              <li key={w.id}>
                <Link
                  href={`/w/${w.id}`}
                  className="flex min-h-11 items-center gap-2 truncate rounded-lg px-2 text-sm hover:bg-surface-2 lg:min-h-9"
                >
                  <Icon name="workspace" size={16} className="text-muted" />
                  <span className={HIDE_COLLAPSED}>{w.name}</span>
                </Link>
              </li>
            ))}
            <li>
              <Link
                href="/onboarding"
                className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm text-primary hover:bg-surface-2 lg:min-h-9"
              >
                <Icon name="plus" size={16} />
                <span className={HIDE_COLLAPSED}>Novo workspace</span>
              </Link>
            </li>
          </ul>
        </details>
      </div>

      <nav aria-label="Principal" className="min-h-0 flex-1 overflow-x-visible overflow-y-auto px-3 py-4 lg:group-data-[sidebar=collapsed]/shell:overflow-visible">
        {NAV_GROUPS.map((group) => (
          <div key={group.title} className="mb-5 last:mb-0">
            <p className={`mb-1.5 px-2.5 text-[0.7rem] font-medium tracking-[0.08em] text-muted uppercase ${HIDE_COLLAPSED}`}>
              {group.title}
            </p>
            <div aria-hidden className="mx-auto mb-2 hidden h-px w-6 bg-border lg:group-data-[sidebar=collapsed]/shell:block" />
            <ul className="flex flex-col gap-0.5">
              {group.items.map((item) => (
                <li key={item.path}>
                  <NavLink
                    href={`${base}${item.path}`}
                    label={item.label}
                    icon={item.icon}
                    exact={item.path === ""}
                  />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className="flex flex-col gap-3 border-t border-border p-3">
        {/* Fora da área rolável: Suporte e Configurações ficam sempre visíveis, mesmo em telas baixas. */}
        <nav aria-label="Conta">
          <ul className="flex flex-col gap-0.5">
            <li>
              <NavLink href={`${base}/support`} label="Suporte" icon="help" />
            </li>
            <li>
              <NavLink href={`${base}/settings`} label="Configurações" icon="settings" />
            </li>
          </ul>
        </nav>
        {/* Na gaveta (celular) o tema fica aqui; no desktop ele está na barra superior. */}
        <div className="flex items-center justify-between gap-2 px-2.5 lg:hidden">
          <span className="text-sm text-muted">Tema</span>
          <ThemeToggle initial={theme} />
        </div>
      </div>
    </div>
  );

  return (
    <div
      id="app-shell"
      data-sidebar={collapsed ? "collapsed" : "expanded"}
      className="group/shell min-h-screen transition-[grid-template-columns] duration-300 ease-out lg:grid lg:grid-cols-[17rem_minmax(0,1fr)] lg:data-[sidebar=collapsed]:grid-cols-[5.5rem_minmax(0,1fr)]"
    >
      {stylesheet ? (
        // Cores do workspace validadas (#rrggbb) e com contraste AA conferido na API (ADR-012).
        <style nonce={nonce} data-workspace-appearance="">
          {stylesheet}
        </style>
      ) : null}
      <PointerEffects />
      <Hotkeys />
      {/* Barra lateral flutuante: cartão com respiro em volta (desktop). */}
      {/* z-40: a barra lateral (sticky) forma seu próprio contexto de empilhamento; sem isso as dicas do menu recolhido ficam atrás do conteúdo. */}
      <aside className="sticky top-0 z-40 hidden h-screen p-3 pr-0 lg:block">
        <div className="h-full overflow-visible rounded-2xl border border-border bg-surface shadow-[var(--shadow-card)]">
          {sidebar}
        </div>
      </aside>
      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border bg-[color-mix(in_srgb,var(--color-bg)_80%,transparent)] px-2 backdrop-blur-xl sm:px-4 lg:h-16 lg:border-transparent lg:px-6">
          <div className="lg:hidden">
            <MobileNav title="Menu principal">{sidebar}</MobileNav>
          </div>
          <SidebarToggle initialCollapsed={collapsed} />
          <p className="min-w-0 truncate text-sm font-semibold sm:hidden">{workspace.name}</p>
          <div className="hidden flex-1 sm:block">
            <CommandMenu workspaceId={workspace.id} items={commands} />
          </div>
          <div className="ml-auto flex items-center gap-2">
            <div className="hidden lg:block">
              <ThemeToggle initial={theme} />
            </div>
            <details className="relative">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-1.5 transition-colors hover:bg-surface-2 lg:min-h-10">
                <span
                  aria-hidden
                  className="inline-flex size-8 items-center justify-center rounded-full bg-gradient-to-br from-primary-soft to-surface-2 text-sm font-semibold text-primary ring-1 ring-border"
                >
                  {userInitial}
                </span>
                <span className="sr-only">Conta</span>
                <Icon name="chevronDown" size={14} className="hidden text-muted sm:block" />
              </summary>
              <div className="pop absolute right-0 z-40 mt-2 w-64 rounded-xl border border-border bg-surface p-1.5 shadow-[var(--shadow-raised)]">
                {email ? (
                  <p className="truncate px-2.5 py-2 text-sm" title={email}>
                    {email}
                    <span className="block text-xs text-muted">{ROLE_LABELS[workspace.role]}</span>
                  </p>
                ) : null}
                <Link
                  href="/conta"
                  className="flex min-h-11 items-center gap-2 rounded-lg px-2.5 text-sm text-muted hover:bg-surface-2 hover:text-text lg:min-h-9"
                >
                  <Icon name="settings" size={16} /> Minha conta
                </Link>
                <Link
                  href={`${base}/support`}
                  className="flex min-h-11 items-center gap-2 rounded-lg px-2.5 text-sm text-muted hover:bg-surface-2 hover:text-text lg:min-h-9"
                >
                  <Icon name="help" size={16} /> Passo a passo de uso
                </Link>
                <form action={signOut} className="border-t border-border pt-1.5">
                  <button
                    type="submit"
                    className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2.5 text-sm text-muted hover:bg-surface-2 hover:text-text lg:min-h-9"
                  >
                    <Icon name="logout" size={16} /> Sair
                  </button>
                </form>
              </div>
            </details>
          </div>
        </header>
        <main id="conteudo" className="min-w-0 flex-1 overflow-x-clip px-4 py-6 sm:px-6 lg:px-6 lg:pt-4 lg:pb-10">
          <div className="mx-auto w-full max-w-[90rem]">
            <PageTransition>{children}</PageTransition>
          </div>
        </main>
      </div>
    </div>
  );
}

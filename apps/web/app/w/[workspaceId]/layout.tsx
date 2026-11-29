import { pageSchema, workspaceSchema } from "@prospect-ai/contracts";
import { cookies, headers } from "next/headers";
import Link from "next/link";
import type { ReactNode } from "react";
import { signOut } from "@/app/actions";
import { Icon, type IconName } from "@/components/icons/icon";
import { MobileNav } from "@/components/shell/mobile-nav";
import { NavLink } from "@/components/shell/nav-link";
import { ThemeToggle } from "@/components/theme-toggle";
import { loadAppearance, workspaceStylesheet } from "@/lib/appearance";
import { ROLE_LABELS } from "@/lib/member-permissions";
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

function initials(name: string): string {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "");
  return letters.join("") || "W";
}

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
  const stylesheet = workspaceStylesheet(appearance);
  const nonce = headerStore.get("x-nonce") ?? undefined;
  const userInitial = (email?.[0] ?? "?").toUpperCase();

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 px-4 pt-4 pb-3">
        <span
          aria-hidden
          className="inline-flex size-8 items-center justify-center rounded-lg bg-primary text-primary-text shadow-[inset_0_1px_0_rgb(255_255_255/0.18)]"
        >
          <Icon name="radar" size={18} />
        </span>
        <span className="text-[0.95rem] font-semibold tracking-tight">Prospect AI</span>
      </div>

      <div className="px-3">
        <details className="group rounded-2xl border border-border bg-surface shadow-[var(--shadow-card)]">
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-xl px-2.5 py-2 hover:bg-surface-2">
            <span
              aria-hidden
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-xs font-semibold text-primary"
            >
              {initials(workspace.name)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium" title={workspace.name}>
                {workspace.name}
              </span>
              <span className="block text-xs text-muted">{ROLE_LABELS[workspace.role]}</span>
            </span>
            <Icon
              name="chevronDown"
              size={16}
              className="text-muted transition-transform group-open:rotate-180"
            />
            <span className="sr-only">Trocar workspace</span>
          </summary>
          <ul className="flex flex-col gap-0.5 border-t border-border p-1.5">
            {others.map((w) => (
              <li key={w.id}>
                <Link
                  href={`/w/${w.id}`}
                  className="flex min-h-11 items-center gap-2 truncate rounded-lg px-2 text-sm hover:bg-surface-2 lg:min-h-9"
                >
                  <Icon name="workspace" size={16} className="text-muted" /> {w.name}
                </Link>
              </li>
            ))}
            <li>
              <Link
                href="/onboarding"
                className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm text-primary hover:bg-surface-2 lg:min-h-9"
              >
                <Icon name="plus" size={16} /> Novo workspace
              </Link>
            </li>
          </ul>
        </details>
      </div>

      <nav aria-label="Principal" className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.title} className="mb-5 last:mb-0">
            <p className="mb-1.5 px-2.5 text-[0.7rem] font-medium tracking-[0.08em] text-muted uppercase">
              {group.title}
            </p>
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
        {/* Fora da área rolável: Configurações fica sempre visível, mesmo em telas baixas. */}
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
    <div className="min-h-screen lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      {stylesheet ? (
        // Cores do workspace validadas (#rrggbb) e com contraste AA conferido na API (ADR-012).
        <style nonce={nonce} data-workspace-appearance="">
          {stylesheet}
        </style>
      ) : null}
      <aside className="sticky top-0 hidden h-screen border-r border-border bg-surface lg:block">
        {sidebar}
      </aside>
      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border bg-[color-mix(in_srgb,var(--color-surface)_85%,transparent)] px-2 backdrop-blur-md sm:px-4 lg:h-16 lg:px-8">
          <div className="lg:hidden">
            <MobileNav title="Menu principal">{sidebar}</MobileNav>
          </div>
          <p className="min-w-0 truncate text-sm font-semibold sm:hidden">{workspace.name}</p>
          <form
            method="get"
            action={`${base}/leads`}
            role="search"
            aria-label="Buscar leads"
            className="hidden max-w-md flex-1 sm:block"
          >
            <label htmlFor="busca-global" className="sr-only">
              Pesquisar leads
            </label>
            <div className="relative">
              <Icon
                name="search"
                size={16}
                className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
              />
              <input
                id="busca-global"
                name="q"
                type="search"
                minLength={2}
                placeholder="Pesquisar leads…"
                className="h-9 w-full rounded-lg border border-border bg-surface-2 pr-3 pl-9 text-sm text-text placeholder:text-muted hover:border-border-strong focus:border-primary focus:bg-surface focus:ring-4 focus:ring-primary-ring focus:outline-none"
              />
            </div>
          </form>
          <div className="ml-auto flex items-center gap-2">
            <div className="hidden lg:block">
              <ThemeToggle initial={theme} />
            </div>
            <details className="relative">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-1.5 hover:bg-surface-2 lg:min-h-10">
                <span
                  aria-hidden
                  className="inline-flex size-8 items-center justify-center rounded-full bg-primary-soft text-sm font-semibold text-primary"
                >
                  {userInitial}
                </span>
                <span className="sr-only">Conta</span>
                <Icon name="chevronDown" size={14} className="hidden text-muted sm:block" />
              </summary>
              <div className="absolute right-0 z-40 mt-2 w-64 rounded-2xl border border-border bg-surface p-1.5 shadow-[var(--shadow-raised)]">
                {email ? (
                  <p className="truncate px-2.5 py-2 text-sm" title={email}>
                    {email}
                    <span className="block text-xs text-muted">{ROLE_LABELS[workspace.role]}</span>
                  </p>
                ) : null}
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
        <main id="conteudo" className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <div className="mx-auto w-full max-w-[90rem]">{children}</div>
        </main>
      </div>
    </div>
  );
}

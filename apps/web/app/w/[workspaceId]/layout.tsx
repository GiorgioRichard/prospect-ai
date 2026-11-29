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

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex flex-col gap-2 border-b border-border p-4">
        <div className="flex items-center gap-3">
          <span
            aria-hidden
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-text"
          >
            {initials(workspace.name)}
          </span>
          <div className="min-w-0">
            <p className="truncate font-bold" title={workspace.name}>
              {workspace.name}
            </p>
            <p className="text-xs text-muted">{ROLE_LABELS[workspace.role]}</p>
          </div>
        </div>
        <details className="group text-sm">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between rounded-lg px-2 text-muted hover:bg-surface-2 hover:text-text lg:min-h-9">
            Trocar workspace
            <Icon
              name="chevronDown"
              size={16}
              className="transition-transform group-open:rotate-180"
            />
          </summary>
          <ul className="mt-1 flex flex-col gap-1">
            {others.map((w) => (
              <li key={w.id}>
                <Link
                  href={`/w/${w.id}`}
                  className="flex min-h-11 items-center truncate rounded-lg px-2 hover:bg-surface-2 lg:min-h-9"
                >
                  {w.name}
                </Link>
              </li>
            ))}
            <li>
              <Link
                href="/onboarding"
                className="flex min-h-11 items-center gap-2 rounded-lg px-2 hover:bg-surface-2 lg:min-h-9"
              >
                <Icon name="plus" size={16} /> Novo workspace
              </Link>
            </li>
          </ul>
        </details>
      </div>

      <nav aria-label="Principal" className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.title} className="mb-4 last:mb-0">
            <p className="mb-1 px-3 text-xs font-medium tracking-wider text-muted uppercase">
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

      <div className="flex flex-col gap-3 border-t border-border p-4">
        {/* Fora da área rolável: Configurações fica sempre visível, mesmo em telas baixas. */}
        <nav aria-label="Conta" className="-mx-1">
          <NavLink href={`${base}/settings`} label="Configurações" icon="settings" />
        </nav>
        {email ? (
          <p className="truncate text-sm" title={email}>
            {email}
          </p>
        ) : null}
        <div className="flex items-center justify-between gap-2">
          <form action={signOut}>
            <button
              type="submit"
              className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm text-muted hover:bg-surface-2 hover:text-text"
            >
              <Icon name="logout" size={18} /> Sair
            </button>
          </form>
          <ThemeToggle initial={theme} />
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[17rem_minmax(0,1fr)]">
      {stylesheet ? (
        // Cores do workspace validadas (#rrggbb) e com contraste AA conferido na API (ADR-012).
        <style nonce={nonce} data-workspace-appearance="">
          {stylesheet}
        </style>
      ) : null}
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-border bg-surface px-4 py-2 lg:hidden">
        <MobileNav title="Menu principal">{sidebar}</MobileNav>
        <p className="min-w-0 flex-1 truncate font-bold">{workspace.name}</p>
      </header>
      <aside className="sticky top-0 hidden h-screen border-r border-border bg-surface lg:block">
        {sidebar}
      </aside>
      <main id="conteudo" className="min-w-0 px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
        {children}
      </main>
    </div>
  );
}

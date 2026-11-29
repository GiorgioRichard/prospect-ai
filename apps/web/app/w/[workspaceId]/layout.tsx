import { pageSchema, workspaceSchema } from "@prospect-ai/contracts";
import Link from "next/link";
import type { ReactNode } from "react";
import { signOut } from "@/app/actions";
import { Button } from "@/components/ui";
import { ROLE_LABELS } from "@/lib/member-permissions";
import { loadWorkspace } from "@/lib/workspace";

/** Navegação de docs/DESIGN-SYSTEM.md; itens de épicos futuros aparecem desabilitados. */
const UPCOMING: readonly string[] = [];

export default async function WorkspaceLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const { workspace, email, api } = await loadWorkspace(workspaceId);
  const list = await api.get("/v1/workspaces?limit=100", pageSchema(workspaceSchema));
  const others = list.ok ? list.data.items.filter((w) => w.id !== workspace.id) : [];
  const base = `/w/${workspace.id}`;

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="border-b border-border bg-surface md:w-64 md:border-b-0 md:border-r">
        <div className="flex flex-col gap-1 p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">Workspace</p>
          <p className="font-bold">{workspace.name}</p>
          <p className="text-sm text-muted">{ROLE_LABELS[workspace.role]}</p>
          {others.length > 0 ? (
            <details className="mt-2 text-sm">
              <summary className="cursor-pointer text-primary">Trocar workspace</summary>
              <ul className="mt-2 flex flex-col gap-1">
                {others.map((w) => (
                  <li key={w.id}>
                    <Link href={`/w/${w.id}`} className="underline">
                      {w.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          <Link href="/onboarding" className="mt-1 text-sm text-primary underline">
            Novo workspace
          </Link>
        </div>
        <nav aria-label="Principal" className="px-2 pb-4">
          <ul className="flex flex-col gap-1">
            <li>
              <Link href={base} className="block rounded-md px-3 py-2 hover:bg-bg">
                Visão geral
              </Link>
            </li>
            <li>
              <Link href={`${base}/pilot`} className="block rounded-md px-3 py-2 hover:bg-bg">
                Piloto
              </Link>
            </li>
            <li>
              <Link href={`${base}/radar`} className="block rounded-md px-3 py-2 hover:bg-bg">
                Radar
              </Link>
            </li>
            <li>
              <Link href={`${base}/search`} className="block rounded-md px-3 py-2 hover:bg-bg">
                Buscar empresas
              </Link>
            </li>
            <li>
              <Link href={`${base}/leads`} className="block rounded-md px-3 py-2 hover:bg-bg">
                Leads
              </Link>
            </li>
            <li>
              <Link href={`${base}/pipeline`} className="block rounded-md px-3 py-2 hover:bg-bg">
                Pipeline
              </Link>
            </li>
            <li>
              <Link href={`${base}/messages`} className="block rounded-md px-3 py-2 hover:bg-bg">
                Mensagens
              </Link>
            </li>
            <li>
              <Link href={`${base}/diagnostics`} className="block rounded-md px-3 py-2 hover:bg-bg">
                Diagnósticos
              </Link>
            </li>
            <li>
              <Link href={`${base}/evidences`} className="block rounded-md px-3 py-2 hover:bg-bg">
                Revisão de evidências
              </Link>
            </li>
            {UPCOMING.map((label) => (
              <li key={label}>
                <span aria-disabled="true" className="block rounded-md px-3 py-2 text-muted">
                  {label} <span className="text-xs">(em breve)</span>
                </span>
              </li>
            ))}
            <li>
              <Link href={`${base}/settings/profiles`} className="block rounded-md px-3 py-2 hover:bg-bg">
                Configurações · Perfis comerciais
              </Link>
            </li>
            <li>
              <Link href={`${base}/settings/members`} className="block rounded-md px-3 py-2 hover:bg-bg">
                Configurações · Membros
              </Link>
            </li>
            <li>
              <Link href={`${base}/settings/suppression`} className="block rounded-md px-3 py-2 hover:bg-bg">
                Configurações · Supressão
              </Link>
            </li>
          </ul>
        </nav>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-end gap-4 border-b border-border bg-surface px-6 py-3">
          {email ? <span className="text-sm text-muted">{email}</span> : null}
          <form action={signOut}>
            <Button type="submit" variant="secondary">
              Sair
            </Button>
          </form>
        </header>
        <main id="conteudo" className="flex-1 p-6">
          {children}
        </main>
      </div>
    </div>
  );
}

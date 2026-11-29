import { NICHES, SERVICE_LABELS, canManageProfiles } from "@prospect-ai/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { Card, buttonStyles } from "@/components/ui";
import { listProfiles } from "@/lib/profiles";
import { loadWorkspace } from "@/lib/workspace";

export const metadata: Metadata = { title: "Perfis comerciais" };

function summarize(items: string[], max = 3): string {
  return items.length <= max ? items.join(", ") : `${items.slice(0, max).join(", ")} e mais ${items.length - max}`;
}

export default async function ProfilesPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { workspace, api } = await loadWorkspace(workspaceId);
  const result = await listProfiles(api, workspace.id);
  const canManage = canManageProfiles(workspace.role);
  const base = `/w/${workspace.id}/settings/profiles`;

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">Perfis comerciais</h1>
        {canManage ? (
          <Link href={`${base}/new`} className={buttonStyles.primary}>
            Novo perfil
          </Link>
        ) : null}
      </div>
      <p className="text-muted">
        Cada perfil define os serviços que você vende, os nichos de clientes e as cidades em que atua. A busca de
        empresas e o radar usam esses perfis.
      </p>

      {!result.ok ? (
        <Card>
          <p role="alert" className="text-danger">
            {result.error.message} (código {result.error.requestId})
          </p>
        </Card>
      ) : result.data.items.length === 0 ? (
        <Card>
          <h2 className="text-base font-semibold tracking-tight">Nenhum perfil ainda</h2>
          <p className="mt-2 text-muted">
            {canManage
              ? "Crie o primeiro perfil para começar a encontrar empresas."
              : "Peça a um proprietário ou administrador para criar o primeiro perfil."}
          </p>
        </Card>
      ) : (
        <ul className="flex flex-col gap-4">
          {result.data.items.map((profile) => (
            <li key={profile.id}>
              <Card>
                <h2 className="text-base font-semibold tracking-tight">
                  <Link href={`${base}/${profile.id}`} className="underline">
                    {profile.name}
                  </Link>
                </h2>
                <dl className="mt-3 grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
                  <dt className="text-muted">Serviços</dt>
                  <dd>{summarize(profile.services.map((s) => SERVICE_LABELS[s]))}</dd>
                  <dt className="text-muted">Nichos</dt>
                  <dd>{summarize(profile.niches.map((n) => NICHES[n].label))}</dd>
                  <dt className="text-muted">Cidades</dt>
                  <dd>{summarize(profile.regions.map((r) => `${r.name}/${r.uf}`))}</dd>
                </dl>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

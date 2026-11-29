import { pilotOverviewSchema } from "@prospect-ai/contracts";
import { canManageProfiles } from "@prospect-ai/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { Card, buttonStyles } from "@/components/ui";
import { ROLE_LABELS } from "@/lib/member-permissions";
import { formatRatio } from "@/lib/pilot";
import { listProfiles } from "@/lib/profiles";
import { loadWorkspace } from "@/lib/workspace";

export const metadata: Metadata = { title: "Visão geral" };

export default async function WorkspaceOverviewPage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const { workspace, userId, api } = await loadWorkspace(workspaceId);
  const [profiles, pilot] = await Promise.all([
    listProfiles(api, workspace.id),
    api.get(`/v1/workspaces/${workspace.id}/pilot`, pilotOverviewSchema),
  ]);
  const pilotData = pilot.ok ? pilot.data : null;
  const hasProfiles = profiles.ok && profiles.data.items.length > 0;
  const base = `/w/${workspace.id}/settings/profiles`;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Visão geral · {workspace.name}</h1>
      {!hasProfiles && profiles.ok ? (
        <Card>
          <h2 className="text-lg font-medium">Comece pelo perfil comercial</h2>
          <p className="mt-2 text-muted">
            Diga quais serviços você vende, para quais nichos e em quais cidades. A busca de empresas e o radar
            partem daqui.
          </p>
          {canManageProfiles(workspace.role) ? (
            <Link href={`${base}/new`} className={`${buttonStyles.primary} mt-4`}>
              Criar primeiro perfil
            </Link>
          ) : (
            <p className="mt-4 text-sm text-muted">Peça a um proprietário ou administrador para criar o perfil.</p>
          )}
        </Card>
      ) : (
        <Card>
          <h2 className="text-lg font-medium">Jornada</h2>
          <p className="mt-2 text-muted">
            Busque ou importe empresas, audite os sites, revise as evidências, acompanhe o radar semanal, prepare mensagens e
            diagnósticos e registre tudo no pipeline.
          </p>
          <div className="mt-4 flex flex-wrap gap-4 text-sm">
            <Link href={`/w/${workspace.id}/radar`} className="text-primary underline">
              Radar
            </Link>
            <Link href={`/w/${workspace.id}/evidences`} className="text-primary underline">
              Revisão de evidências
            </Link>
            <Link href={`/w/${workspace.id}/pipeline`} className="text-primary underline">
              Pipeline
            </Link>
            <Link href={base} className="text-primary underline">
              Perfis comerciais
            </Link>
          </div>
        </Card>
      )}
      {pilotData?.plan && pilotData.metrics ? (
        <Card>
          <h2 className="text-lg font-medium">Piloto · {pilotData.plan.name}</h2>
          <p className="mt-2 text-sm">
            {pilotData.metrics.companies.total} de {pilotData.metrics.companies.target} empresas · precisão{" "}
            {formatRatio(pilotData.metrics.precision.value)} ({pilotData.metrics.precision.sample} revisões) · {pilotData.metrics.funnel.contacted}{" "}
            contatadas · {pilotData.metrics.funnel.replied} responderam ·{" "}
            {pilotData.gates.filter((g) => g.status === "PASS").length} de {pilotData.gates.length} gates aprovados
            {pilotData.decision ? " · decisão registrada" : ""}
          </p>
          <Link href={`/w/${workspace.id}/pilot`} className="mt-3 inline-block text-primary underline">
            Abrir o piloto
          </Link>
        </Card>
      ) : null}
      <Card>
        <h2 className="text-lg font-medium">Seu acesso</h2>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-muted">Papel</dt>
          <dd>{ROLE_LABELS[workspace.role]}</dd>
          <dt className="text-muted">Seu ID de usuário</dt>
          <dd>
            <code className="break-all">{userId}</code>
          </dd>
        </dl>
        <p className="mt-2 text-sm text-muted">
          Compartilhe este ID com um administrador de outro workspace para ser adicionado a ele.
        </p>
      </Card>
    </div>
  );
}

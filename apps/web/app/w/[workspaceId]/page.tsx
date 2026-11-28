import { canManageProfiles } from "@prospect-ai/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { Card, buttonStyles } from "@/components/ui";
import { ROLE_LABELS } from "@/lib/member-permissions";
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
  const profiles = await listProfiles(api, workspace.id);
  const hasProfiles = profiles.ok && profiles.data.items.length > 0;
  const base = `/w/${workspace.id}/settings/profiles`;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <h1 className="text-2xl font-bold">Visão geral · {workspace.name}</h1>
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
          <h2 className="text-lg font-medium">Próximos passos</h2>
          <p className="mt-2 text-muted">
            Busca de empresas, radar, leads e pipeline chegam nos próximos épicos. Seus perfis comerciais já estão
            prontos para serem usados por eles.
          </p>
          <Link href={base} className="mt-4 inline-block text-primary underline">
            Ver perfis comerciais
          </Link>
        </Card>
      )}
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

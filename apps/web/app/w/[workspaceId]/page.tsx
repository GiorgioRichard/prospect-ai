import type { Metadata } from "next";
import { Card } from "@/components/ui";
import { ROLE_LABELS } from "@/lib/member-permissions";
import { loadWorkspace } from "@/lib/workspace";

export const metadata: Metadata = { title: "Visão geral" };

export default async function WorkspaceOverviewPage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const { workspace, userId } = await loadWorkspace(workspaceId);

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <h1 className="text-2xl font-bold">Visão geral · {workspace.name}</h1>
      <Card>
        <h2 className="text-lg font-medium">Próximos passos</h2>
        <p className="mt-2 text-muted">
          Radar, busca de empresas, leads e pipeline chegam nos próximos épicos. Por enquanto, você pode
          gerenciar os membros do workspace.
        </p>
      </Card>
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

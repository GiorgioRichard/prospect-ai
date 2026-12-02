import { randomUUID } from "node:crypto";
import { canManageBackups } from "@prospect-ai/domain";
import type { Metadata } from "next";
import { Card, CardHeader, EmptyState, PageHeader, buttonStyles } from "@/components/ui";
import { Icon } from "@/components/icons/icon";
import { exportErrorMessage } from "@/lib/backup";
import { loadWorkspace } from "@/lib/workspace";
import { RestoreForm } from "./restore-form";

export const metadata: Metadata = { title: "Backup" };

/** Backup das buscas comerciais (E17): exportar e restaurar. Só proprietários e administradores. */
export default async function BackupPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<{ export?: string }>;
}) {
  const { workspaceId } = await params;
  const { export: exportCode } = await searchParams;
  const { workspace } = await loadWorkspace(workspaceId);
  const base = `/w/${workspace.id}/settings/backup`;

  if (!canManageBackups(workspace.role)) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Backup" description="Cópia dos perfis, buscas, leads e histórico do workspace." />
        <Card>
          <EmptyState icon="members" title="Só proprietários e administradores fazem backup">
            O arquivo leva todos os leads e o histórico do workspace. Peça a um administrador se precisar de uma cópia.
          </EmptyState>
        </Card>
      </div>
    );
  }

  const exportError = exportErrorMessage(exportCode);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Backup"
        description="Guarde uma cópia das buscas comerciais e restaure neste ou em outro workspace seu."
      />

      <Card>
        <CardHeader
          icon="download"
          title="Exportar"
          description="Arquivo JSON com perfis comerciais, histórico de buscas e importações, leads com etapa, notas e mudanças de etapa."
        />
        <ul className="mb-4 flex list-disc flex-col gap-1 pl-5 text-sm text-muted">
          <li>Leads que pediram para não ser contatados vão marcados, e a supressão volta junto na restauração.</li>
          <li>Não vão: mensagens, diagnósticos em PDF, links de compartilhamento, evidências e chaves de acesso.</li>
          <li>O arquivo tem dados de empresas e contatos comerciais: guarde em local seguro.</li>
        </ul>
        {exportError ? (
          <p role="alert" className="mb-4 text-sm text-danger">
            {exportError}
          </p>
        ) : null}
        <a href={`${base}/export`} download className={buttonStyles.primary}>
          <Icon name="download" size={18} />
          Baixar backup
        </a>
      </Card>

      <Card>
        <CardHeader
          icon="upload"
          title="Restaurar"
          description="Primeiro conferimos o arquivo e mostramos o que entra; só gravamos depois da sua confirmação."
        />
        <RestoreForm workspaceId={workspace.id} workspaceName={workspace.name} idempotencyKey={randomUUID()} />
      </Card>
    </div>
  );
}

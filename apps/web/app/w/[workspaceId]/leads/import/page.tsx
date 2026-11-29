import { randomUUID } from "node:crypto";
import { canImportData } from "@prospect-ai/domain";
import { CSV_COLUMNS } from "@prospect-ai/providers";
import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui";
import { loadWorkspace } from "@/lib/workspace";
import { ImportForm } from "./import-form";

export const metadata: Metadata = { title: "Importar CSV" };

export default async function ImportPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { workspace } = await loadWorkspace(workspaceId);
  const base = `/w/${workspace.id}/leads`;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Link href={base} className="text-sm text-primary underline">
        ← Leads
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">Importar empresas de um CSV</h1>
      <Card>
        <h2 className="text-base font-semibold tracking-tight">Formato</h2>
        <p className="mt-2 text-sm">
          Colunas aceitas:{" "}
          {CSV_COLUMNS.map((c, i) => (
            <span key={c}>
              <code>{c}</code>
              {i < CSV_COLUMNS.length - 1 ? ", " : ""}
            </span>
          ))}
          . Só <code>nome</code> é
          obrigatória. Outras colunas são ignoradas e não são guardadas.
        </p>
        <a href={`${base}/import/template`} className="mt-3 inline-block text-primary underline" download>
          Baixar modelo de CSV
        </a>
      </Card>
      <Card>
        {canImportData(workspace.role) ? (
          <ImportForm workspaceId={workspace.id} idempotencyKey={randomUUID()} />
        ) : (
          <p role="alert">Apenas proprietários e administradores importam dados.</p>
        )}
      </Card>
      <p className="text-sm text-muted">
        O arquivo original não é guardado: ficam só as empresas válidas, a sua declaração de origem e o relatório das linhas
        rejeitadas, que você pode baixar na página da importação.
      </p>
    </div>
  );
}

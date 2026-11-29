import { diagnosticListItemSchema } from "@prospect-ai/contracts";
import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { Card } from "@/components/ui";
import { loadWorkspace } from "@/lib/workspace";

export const metadata: Metadata = { title: "Diagnósticos" };

const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
const STATUS = { PENDING: "Em preparação", READY: "Pronto", FAILED: "Falhou" } as const;

export default async function DiagnosticsPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { workspace, api } = await loadWorkspace(workspaceId);
  const result = await api.get(`/v1/workspaces/${workspace.id}/diagnostics`, z.object({ items: z.array(diagnosticListItemSchema) }));

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">Diagnósticos</h1>
        <p className="mt-1 text-sm text-muted">
          PDFs gerados só com evidências aprovadas e vigentes. Cada versão é imutável; links públicos expiram e podem ser revogados.
          Para gerar, abra um lead.
        </p>
      </div>
      {!result.ok ? (
        <p role="alert" className="text-danger">
          {result.error.message}
        </p>
      ) : result.data.items.length === 0 ? (
        <Card>
          <p className="text-sm text-muted">Nenhum diagnóstico ainda. Aprove evidências de um lead e gere o PDF no detalhe dele.</p>
        </Card>
      ) : (
        <div tabIndex={0} className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Diagnósticos do workspace</caption>
            <thead className="text-muted">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">Lead</th>
                <th scope="col" className="px-4 py-2 font-medium">Versão</th>
                <th scope="col" className="px-4 py-2 font-medium">Situação</th>
                <th scope="col" className="px-4 py-2 font-medium">Links ativos</th>
                <th scope="col" className="px-4 py-2 font-medium">Aberturas</th>
                <th scope="col" className="px-4 py-2 font-medium">Atualizado</th>
              </tr>
            </thead>
            <tbody>
              {result.data.items.map((d) => (
                <tr key={d.id} className="border-t border-border">
                  <th scope="row" className="px-4 py-3 font-normal">
                    <Link href={`/w/${workspace.id}/leads/${d.leadId}#diagnostico`} className="text-primary underline">
                      {d.leadName}
                    </Link>
                  </th>
                  <td className="px-4 py-3">v{d.currentVersion}</td>
                  <td className="px-4 py-3">{d.latestStatus ? STATUS[d.latestStatus] : "—"}</td>
                  <td className="px-4 py-3">{d.activeShares}</td>
                  <td className="px-4 py-3">{d.totalAccesses}</td>
                  <td className="px-4 py-3 text-muted">{dateTime.format(new Date(d.updatedAt))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

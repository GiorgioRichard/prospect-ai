import { PIPELINE_COLUMN_LIMIT, pipelineSchema } from "@prospect-ai/contracts";
import { NICHES, STAGE_LABELS, canWrite } from "@prospect-ai/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui";
import { timeInStage } from "@/lib/pipeline";
import { loadWorkspace } from "@/lib/workspace";
import { MoveStageForm } from "./stage-forms";

export const metadata: Metadata = { title: "Pipeline" };

export default async function PipelinePage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { workspace, api } = await loadWorkspace(workspaceId);
  const result = await api.get(`/v1/workspaces/${workspace.id}/pipeline`, pipelineSchema);
  const writer = canWrite(workspace.role);
  const now = new Date();

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Pipeline</h1>
        <p className="mt-1 text-sm text-muted">
          Cada mudança de etapa fica no histórico do lead com autor e data. Use “Mover para…” em cada cartão; Perdido pede o motivo.
        </p>
      </div>

      {!result.ok ? (
        <Card>
          <p role="alert" className="text-danger">
            {result.error.message} (código {result.error.requestId})
          </p>
        </Card>
      ) : (
        <div className="relative flex gap-4 overflow-x-auto pb-4" role="list" aria-label="Etapas do pipeline">
          {result.data.columns.map((column) => (
            <section
              key={column.stage}
              role="listitem"
              aria-labelledby={`col-${column.stage}`}
              className="flex w-72 shrink-0 flex-col gap-3 rounded-lg border border-border bg-surface p-3"
            >
              <h2 id={`col-${column.stage}`} className="flex items-baseline justify-between font-medium">
                <span>{STAGE_LABELS[column.stage]}</span>
                <span className="text-sm text-muted">{column.count}</span>
              </h2>
              {column.items.length === 0 ? <p className="text-sm text-muted">Nenhum lead.</p> : null}
              <ul className="flex flex-col gap-3">
                {column.items.map((card) => (
                  <li key={card.id} className="rounded-md border border-border bg-bg p-3 text-sm">
                    <Link href={`/w/${workspace.id}/leads/${card.id}`} className="font-medium text-primary underline">
                      {card.name}
                    </Link>
                    <p className="mt-1 text-xs text-muted">
                      {[card.niche ? NICHES[card.niche].label : null, card.municipality ? `${card.municipality.name}/${card.municipality.uf}` : null]
                        .filter(Boolean)
                        .join(" · ") || "—"}
                    </p>
                    <p className="mt-1 text-xs text-muted">Nesta etapa há {timeInStage(new Date(card.stageSince), now)}</p>
                    {writer ? (
                      <div className="mt-2">
                        <MoveStageForm
                          key={`${card.stage}-${card.version}`}
                          workspaceId={workspace.id}
                          leadId={card.id}
                          stage={card.stage}
                          version={card.version}
                          leadName={card.name}
                          compact
                        />
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
              {column.count > PIPELINE_COLUMN_LIMIT ? (
                <Link href={`/w/${workspace.id}/leads?stage=${column.stage}`} className="text-sm text-primary underline">
                  Ver todos os {column.count}
                </Link>
              ) : null}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

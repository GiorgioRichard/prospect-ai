import { PIPELINE_COLUMN_LIMIT, pipelineSchema } from "@prospect-ai/contracts";
import { NICHES, STAGE_LABELS, canWrite } from "@prospect-ai/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/icons/icon";
import { WorkTypeList } from "@/components/work-type";
import { Card, PageHeader, StatusPill } from "@/components/ui";
import { STAGE_TONES, timeInStage } from "@/lib/pipeline";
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
      <PageHeader
        title="Pipeline"
        description="Cada mudança de etapa fica no histórico do lead com autor e data. Use “Mover para…” em cada cartão; Perdido pede o motivo."
      />

      {!result.ok ? (
        <Card>
          <p role="alert" className="text-danger">
            {result.error.message} (código {result.error.requestId})
          </p>
        </Card>
      ) : (
        <div className="relative -mx-4 flex gap-3 overflow-x-auto px-4 pb-4 sm:mx-0 sm:px-0" role="list" aria-label="Etapas do pipeline" tabIndex={0}>
          {result.data.columns.map((column) => (
            <section
              key={column.stage}
              role="listitem"
              aria-labelledby={`col-${column.stage}`}
              className="flex w-72 shrink-0 flex-col gap-2 rounded-2xl border border-border bg-surface-2/60 p-2"
            >
              <h2 id={`col-${column.stage}`} className="flex items-center justify-between gap-2 px-1.5 pt-1 text-sm font-semibold">
                <StatusPill tone={STAGE_TONES[column.stage]}>{STAGE_LABELS[column.stage]}</StatusPill>
                <span className="rounded-md bg-surface px-1.5 text-xs font-medium text-muted tabular-nums ring-1 ring-border">
                  {column.count}
                </span>
              </h2>
              {column.items.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border-strong px-3 py-6 text-center text-sm text-muted">
                  Nenhum lead.
                </p>
              ) : null}
              <ul className="flex flex-col gap-2">
                {column.items.map((card) => (
                  <li key={card.id} className="rounded-xl border border-border bg-surface p-3 text-sm shadow-[var(--shadow-card)] transition-colors hover:border-border-strong">
                    <Link href={`/w/${workspace.id}/leads/${card.id}`} className="font-medium hover:text-primary hover:underline">
                      {card.name}
                    </Link>
                    <p className="mt-1 text-xs text-muted">
                      {[card.niche ? NICHES[card.niche].label : null, card.municipality ? `${card.municipality.name}/${card.municipality.uf}` : null]
                        .filter(Boolean)
                        .join(" · ") || "—"}
                    </p>
                    <div className="mt-2">
                      <WorkTypeList workTypes={card.workTypes} suggested={card.suggestedWorkTypes} emptyText="Sem tipo de trabalho" />
                    </div>
                    <p className="mt-2 flex items-center gap-1 text-xs text-muted">
                      <Icon name="calendar" size={12} /> Nesta etapa há {timeInStage(new Date(card.stageSince), now)}
                    </p>
                    {writer ? (
                      <div className="mt-3 border-t border-border pt-2">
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
                <Link href={`/w/${workspace.id}/leads?stage=${column.stage}`} className="px-1.5 py-1 text-sm text-primary underline">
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

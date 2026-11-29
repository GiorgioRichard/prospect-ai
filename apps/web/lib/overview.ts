import type { Pipeline } from "@prospect-ai/contracts";
import { PIPELINE_STAGES, STAGE_LABELS, type PipelineStage } from "@prospect-ai/domain";

/** Etapas do funil na ordem do pipeline, sem Perdido (mostrado à parte). */
export const FUNNEL_STAGES = PIPELINE_STAGES.filter((s) => s !== "LOST");

export interface OverviewNumbers {
  readonly total: number;
  /** Contatado até Em negociação: conversas abertas. */
  readonly inProgress: number;
  /** Respondeu em diante (inclui Cliente, exclui Perdido). */
  readonly replied: number;
  readonly won: number;
  readonly lost: number;
  readonly funnel: ReadonlyArray<{ stage: PipelineStage; label: string; count: number; share: number }>;
}

/**
 * Indicadores da Visão geral a partir das contagens reais do pipeline (sem estimativa nem
 * variação inventada). `share` é a fração da maior coluna, usada só para a altura das barras.
 */
export function overviewNumbers(pipeline: Pipeline): OverviewNumbers {
  const count = (stage: PipelineStage) => pipeline.columns.find((c) => c.stage === stage)?.count ?? 0;
  const sum = (stages: readonly PipelineStage[]) => stages.reduce((n, s) => n + count(s), 0);
  const max = Math.max(1, ...FUNNEL_STAGES.map(count));
  return {
    total: sum(PIPELINE_STAGES),
    inProgress: sum(["CONTACTED", "REPLIED", "INTERESTED", "PREVIEW_SENT", "NEGOTIATING"]),
    replied: sum(["REPLIED", "INTERESTED", "PREVIEW_SENT", "NEGOTIATING", "WON"]),
    won: count("WON"),
    lost: count("LOST"),
    funnel: FUNNEL_STAGES.map((stage) => ({
      stage,
      label: STAGE_LABELS[stage],
      count: count(stage),
      share: count(stage) / max,
    })),
  };
}

const intFmt = new Intl.NumberFormat("pt-BR");
export const formatCount = (n: number) => intFmt.format(n);

const DAY_MS = 24 * 60 * 60 * 1000;

/** "Atrasado", "Hoje", "Amanhã" ou "em 3 dias" para o prazo de um follow-up. */
export function dueLabel(dueAt: Date, now: Date): string {
  const startOfDay = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const days = Math.round((startOfDay(dueAt) - startOfDay(now)) / DAY_MS);
  if (dueAt.getTime() < now.getTime() && days <= 0) return days < 0 ? "Atrasado" : "Hoje";
  if (days === 0) return "Hoje";
  if (days === 1) return "Amanhã";
  return `em ${days} dias`;
}

import type { Job, JobStatus } from "@prospect-ai/contracts";

export const JOB_STATUS_LABELS: Readonly<Record<JobStatus, string>> = {
  QUEUED: "Na fila",
  RUNNING: "Em andamento",
  SUCCEEDED: "Concluída",
  PARTIAL: "Concluída com falhas",
  FAILED: "Falhou",
  CANCELED: "Cancelada",
};

export function isActiveJob(status: JobStatus): boolean {
  return status === "QUEUED" || status === "RUNNING";
}

/** Percentual inteiro (0–100) de quantos têm o campo; "—" quando não há base. */
export function percent(part: number, total: number): string {
  return total === 0 ? "—" : `${Math.round((part / total) * 100)}%`;
}

export const JOB_TYPE_LABELS: Readonly<Record<Job["type"], string>> = {
  OSM_SEARCH: "Busca",
  CSV_IMPORT: "Importação",
  AUDIT: "Auditoria",
  RADAR: "Radar",
  DIAGNOSTIC: "Diagnóstico",
  BACKUP_RESTORE: "Restauração de backup",
};

/** Resumo de uma linha do resultado, conforme o tipo do job. */
export function jobSummary(job: Job): string {
  if (!job.result) return "—";
  if (job.type === "AUDIT") return `${job.result.audited} auditados · ${job.result.inconclusive} inconclusivos`;
  if (job.type === "DIAGNOSTIC") return `Versão ${job.result.version} · ${job.result.issues} pontos de atenção`;
  if (job.type === "RADAR") return `${job.result.items} no radar de ${job.result.candidates} avaliados`;
  if (job.type === "BACKUP_RESTORE") return `${job.result.leadsCreated} leads novos · ${job.result.leadsUpdated} atualizados`;
  return `${job.result.created} novos · ${job.result.updated + job.result.merged} atualizados`;
}

import type { JobStatus } from "@prospect-ai/contracts";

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

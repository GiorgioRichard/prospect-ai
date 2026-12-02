import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prospect-ai/db";
import type { BusinessProvider, Fetcher } from "@prospect-ai/providers";
import { runAuditJob } from "./audit-job.js";
import { runBackupRestoreJob } from "./backup-restore-job.js";
import { runDiagnosticJob } from "./diagnostic-job.js";
import { expireEvidences } from "./expiry.js";
import { runImportJob } from "./import-job.js";
import { enqueueWeeklyRadars, runRadarJob } from "./radar-job.js";
import { claimJob, completeJob } from "./queue.js";
import { runSearchJob, type SearchJobOutcome } from "./search-job.js";

export interface WorkerDeps {
  readonly prisma: PrismaClient;
  readonly provider: BusinessProvider;
  readonly pollMs: number;
  readonly lockSeconds: number;
  readonly retryBaseSeconds: number;
  readonly log?: (message: string) => void;
  readonly workerId?: string;
  /** Chave do HMAC de supressão (ADR-009): radar exclui contatos com opt-out. */
  readonly suppressionKey: string;
  /** Cliente HTTP seguro da auditoria (ADR-008). */
  readonly auditFetcher: Fetcher;
  readonly auditDelayMs?: number;
  /** Intervalo da varredura de expiração de evidências (padrão 10 min; 0 desliga). */
  readonly expiryIntervalMs?: number;
  /** Intervalo do agendamento do radar semanal (padrão 15 min; 0 desliga). */
  readonly radarScheduleIntervalMs?: number;
}

export interface WorkerHandle {
  isRunning(): boolean;
  stop(): Promise<void>;
}

/** Reserva e executa um job, se houver. Retorna o resultado ou null quando a fila está vazia. */
export async function processNextJob(deps: WorkerDeps & { workerId: string }): Promise<SearchJobOutcome | null> {
  const job = await claimJob(deps.prisma, deps.workerId, deps.lockSeconds);
  if (!job) return null;
  if (job.type === "OSM_SEARCH") return runSearchJob(job, { ...deps, worker: deps.workerId });
  if (job.type === "CSV_IMPORT") return runImportJob(job, { ...deps, worker: deps.workerId });
  if (job.type === "AUDIT") return runAuditJob(job, { ...deps, worker: deps.workerId });
  if (job.type === "RADAR") return runRadarJob(job, { ...deps, worker: deps.workerId });
  if (job.type === "DIAGNOSTIC") return runDiagnosticJob(job, { ...deps, worker: deps.workerId });
  if (job.type === "BACKUP_RESTORE") return runBackupRestoreJob(job, { ...deps, worker: deps.workerId });
  await completeJob(deps.prisma, job.id, deps.workerId, "FAILED", null, [
    { scope: "job", message: `Tipo de job desconhecido: ${job.type}` },
  ]);
  return "FAILED";
}

/** Laço do worker: processa enquanto houver jobs; quando vazio, espera `pollMs`. */
export function startWorker(deps: WorkerDeps): WorkerHandle {
  const log = deps.log ?? console.info;
  const workerId = deps.workerId ?? `worker-${randomUUID()}`;
  let running = true;
  let wake: (() => void) | undefined;

  const loop = (async () => {
    log(`[worker] iniciado (${workerId})`);
    const expiryIntervalMs = deps.expiryIntervalMs ?? 10 * 60 * 1000;
    let lastExpiry = 0;
    const radarScheduleIntervalMs = deps.radarScheduleIntervalMs ?? 15 * 60 * 1000;
    let lastRadarSchedule = 0;
    while (running) {
      if (expiryIntervalMs > 0 && Date.now() - lastExpiry >= expiryIntervalMs) {
        lastExpiry = Date.now();
        try {
          const expired = await expireEvidences(deps.prisma);
          if (expired > 0) log(`[worker] ${expired} evidências expiradas`);
        } catch (err) {
          log(`[worker] erro na expiração: ${err instanceof Error ? err.name : typeof err}`);
        }
      }
      if (radarScheduleIntervalMs > 0 && Date.now() - lastRadarSchedule >= radarScheduleIntervalMs) {
        lastRadarSchedule = Date.now();
        try {
          const created = await enqueueWeeklyRadars(deps.prisma);
          if (created > 0) log(`[worker] ${created} radares semanais agendados`);
        } catch (err) {
          log(`[worker] erro no agendamento do radar: ${err instanceof Error ? err.name : typeof err}`);
        }
      }
      let outcome: SearchJobOutcome | null = null;
      try {
        outcome = await processNextJob({ ...deps, workerId, log });
        if (outcome) log(`[worker] job concluído: ${outcome}`);
      } catch (err) {
        log(`[worker] erro no laço: ${err instanceof Error ? err.name : typeof err}`);
      }
      if (outcome === null && running) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, deps.pollMs);
          wake = () => {
            clearTimeout(timer);
            resolve();
          };
        });
      }
    }
    log("[worker] encerrado");
  })();

  return {
    isRunning: () => running,
    stop: async () => {
      if (!running) return;
      running = false;
      wake?.();
      await loop;
    },
  };
}

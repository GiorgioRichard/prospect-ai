import type { JobError, JobResult } from "@prospect-ai/contracts";
import type { PrismaClient } from "@prospect-ai/db";

/** Job reservado pelo worker (retorno de app.claim_job, ADR-007). */
export interface ClaimedJob {
  readonly id: string;
  readonly organizationId: string;
  readonly createdBy: string;
  readonly type: string;
  readonly payload: unknown;
  readonly input: unknown;
  readonly attempts: number;
}

interface ClaimRow {
  id: string;
  organization_id: string;
  created_by: string;
  job_type: string;
  payload: unknown;
  input: unknown;
  attempts: number;
}

export async function claimJob(prisma: PrismaClient, worker: string, lockSeconds: number): Promise<ClaimedJob | null> {
  const rows = await prisma.$queryRaw<ClaimRow[]>`SELECT * FROM app.claim_job(${worker}, ${lockSeconds}::int)`;
  const row = rows[0];
  return row
    ? {
        id: row.id,
        organizationId: row.organization_id,
        createdBy: row.created_by,
        type: row.job_type,
        payload: row.payload,
        input: row.input,
        attempts: row.attempts,
      }
    : null;
}

/** Renova o lock e grava o progresso. `null` = o worker perdeu o lock (outro assumiu o job). */
export async function heartbeat(
  prisma: PrismaClient,
  jobId: string,
  worker: string,
  lockSeconds: number,
  progress: { total: number; processed: number },
): Promise<{ cancelRequested: boolean } | null> {
  const rows = await prisma.$queryRaw<{ heartbeat_job: boolean | null }[]>`
    SELECT app.heartbeat_job(${jobId}::uuid, ${worker}, ${lockSeconds}::int, ${JSON.stringify(progress)}::jsonb)`;
  const value = rows[0]?.heartbeat_job;
  return value === null || value === undefined ? null : { cancelRequested: value };
}

export type FinalStatus = "SUCCEEDED" | "PARTIAL" | "FAILED" | "CANCELED";

export async function completeJob(
  prisma: PrismaClient,
  jobId: string,
  worker: string,
  status: FinalStatus,
  /** Resultado do tipo do job (JobResult, AuditJobResult, BackupRestoreResult...). */
  result: JobResult | object | null,
  errors: JobError[],
): Promise<boolean> {
  const rows = await prisma.$queryRaw<{ complete_job: boolean }[]>`
    SELECT app.complete_job(${jobId}::uuid, ${worker}, ${status}, ${result === null ? null : JSON.stringify(result)}::jsonb,
      ${JSON.stringify(errors)}::jsonb)`;
  return rows[0]?.complete_job === true;
}

/** Reagenda com backoff exponencial + jitter, ou marca FAILED quando esgotar as tentativas. */
export async function retryOrFail(
  prisma: PrismaClient,
  jobId: string,
  worker: string,
  error: string,
  baseDelaySeconds: number,
): Promise<"QUEUED" | "FAILED" | null> {
  const rows = await prisma.$queryRaw<{ retry_or_fail_job: "QUEUED" | "FAILED" | null }[]>`
    SELECT app.retry_or_fail_job(${jobId}::uuid, ${worker}, ${error}, ${baseDelaySeconds}::int)`;
  return rows[0]?.retry_or_fail_job ?? null;
}

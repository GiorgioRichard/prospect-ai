import {
  createSearchJobBodySchema,
  type JobCoverageItem,
  type JobError,
  type JobResult,
} from "@prospect-ai/contracts";
import { withUserContext, type PrismaClient } from "@prospect-ai/db";
import { ProviderError, type BusinessProvider } from "@prospect-ai/providers";
import { upsertCandidate } from "./lead-upsert.js";
import { completeJob, heartbeat, retryOrFail, type ClaimedJob } from "./queue.js";

export interface SearchJobDeps {
  readonly prisma: PrismaClient;
  readonly provider: BusinessProvider;
  readonly worker: string;
  readonly lockSeconds: number;
  readonly retryBaseSeconds: number;
  readonly log?: (message: string) => void;
}

export type SearchJobOutcome = "SUCCEEDED" | "PARTIAL" | "FAILED" | "CANCELED" | "RETRY" | "LOST_LOCK";

const MAX_ERRORS = 50;

function emptyResult(): JobResult {
  return { created: 0, updated: 0, merged: 0, duplicateCandidates: 0, skipped: 0, coverage: [] };
}

/**
 * Executa uma busca OSM: para cada cidade × nicho consulta o provedor e grava os leads
 * no contexto do usuário que criou o job (RLS aplicado).
 */
export async function runSearchJob(job: ClaimedJob, deps: SearchJobDeps): Promise<SearchJobOutcome> {
  const { prisma, provider, worker, lockSeconds } = deps;
  const log = deps.log ?? (() => undefined);
  const result = emptyResult();
  const errors: JobError[] = [];

  const payload = createSearchJobBodySchema.safeParse(job.payload);
  if (!payload.success) {
    await completeJob(prisma, job.id, worker, "FAILED", null, [{ scope: "job", message: "Parâmetros do job inválidos" }]);
    return "FAILED";
  }

  const units = payload.data.municipalityIds.flatMap((municipalityId) =>
    payload.data.niches.map((niche) => ({ municipalityId, niche })),
  );
  let remaining = payload.data.limit;
  let processed = 0;
  let failedUnits = 0;

  for (const unit of units) {
    const beat = await heartbeat(prisma, job.id, worker, lockSeconds, { total: units.length, processed });
    if (beat === null) return "LOST_LOCK";
    if (beat.cancelRequested) {
      await completeJob(prisma, job.id, worker, "CANCELED", result, errors);
      return "CANCELED";
    }
    if (remaining <= 0) {
      processed++;
      continue;
    }

    const scope = `${unit.municipalityId}/${unit.niche}`;
    let candidates;
    try {
      candidates = await provider.search({ ...unit, limit: remaining });
    } catch (err) {
      if (err instanceof ProviderError && err.retryable) {
        log(`[worker] job ${job.id}: falha transitória em ${scope}; reagendando`);
        const status = await retryOrFail(prisma, job.id, worker, `${scope}: ${err.message}`, deps.retryBaseSeconds);
        return status === "FAILED" ? "FAILED" : status === "QUEUED" ? "RETRY" : "LOST_LOCK";
      }
      failedUnits++;
      if (errors.length < MAX_ERRORS) {
        errors.push({ scope, message: err instanceof ProviderError ? err.message : "Falha inesperada na consulta" });
      }
      processed++;
      continue;
    }

    const coverage: JobCoverageItem = {
      municipalityId: unit.municipalityId,
      niche: unit.niche,
      found: candidates.length,
      withWebsite: candidates.filter((c) => c.website).length,
      withPhone: candidates.filter((c) => c.phone).length,
      withAddress: candidates.filter((c) => c.street).length,
    };
    result.coverage.push(coverage);

    const batch = candidates.slice(0, remaining);
    result.skipped += candidates.length - batch.length;
    try {
      await withUserContext(prisma, job.createdBy, async (tx) => {
        for (const candidate of batch) {
          const outcome = await upsertCandidate(tx, job.organizationId, job.id, candidate);
          if (outcome === "created") result.created++;
          else if (outcome === "updated") result.updated++;
          else if (outcome === "merged") result.merged++;
          else {
            result.created++;
            result.duplicateCandidates++;
          }
        }
      });
    } catch (err) {
      // Ex.: o criador perdeu acesso ao workspace (RLS). Falha fechada, sem retry.
      log(`[worker] job ${job.id}: falha ao gravar leads (${err instanceof Error ? err.name : typeof err})`);
      await completeJob(prisma, job.id, worker, "FAILED", result, [
        ...errors,
        { scope, message: "Não foi possível gravar os leads (verifique o acesso ao workspace)" },
      ]);
      return "FAILED";
    }
    remaining -= batch.length;
    processed++;
  }

  const status = failedUnits === 0 ? "SUCCEEDED" : failedUnits === units.length ? "FAILED" : "PARTIAL";
  await heartbeat(prisma, job.id, worker, lockSeconds, { total: units.length, processed });
  await completeJob(prisma, job.id, worker, status, result, errors);
  return status;
}

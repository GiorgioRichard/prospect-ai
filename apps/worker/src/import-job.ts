import { createHash } from "node:crypto";
import { importInputRowSchema, importJobPayloadSchema, type JobResult, type ImportInputRow } from "@prospect-ai/contracts";
import { withUserContext } from "@prospect-ai/db";
import type { BusinessCandidate } from "@prospect-ai/providers";
import { z } from "zod";
import { upsertCandidate } from "./lead-upsert.js";
import { completeJob, heartbeat, type ClaimedJob } from "./queue.js";
import type { SearchJobDeps, SearchJobOutcome } from "./search-job.js";

export const CSV_PROVIDER = "CSV";
const BATCH_SIZE = 200;

/**
 * ID estável da linha dentro do workspace: reimportar o mesmo dado atualiza o lead em vez de duplicar.
 * Usa o identificador mais forte disponível (CNPJ, domínio ou nome + cidade + telefone).
 */
export function csvExternalId(row: ImportInputRow): string {
  const key = row.cnpj
    ? `cnpj:${row.cnpj}`
    : row.domain
      ? `domain:${row.domain}|${row.municipalityId ?? ""}`
      : `name:${row.nameNormalized}|${row.municipalityId ?? ""}|${row.phone ?? ""}`;
  return `csv:${createHash("sha256").update(key).digest("hex").slice(0, 40)}`;
}

function toCandidate(row: ImportInputRow): BusinessCandidate {
  return {
    provider: CSV_PROVIDER,
    externalId: csvExternalId(row),
    license: null,
    name: row.name,
    nameNormalized: row.nameNormalized,
    niche: row.niche,
    municipalityId: row.municipalityId,
    website: row.website,
    domain: row.domain,
    phone: row.phone,
    email: row.email,
    street: row.street,
    houseNumber: row.houseNumber,
    district: row.district,
    postcode: row.postcode,
    latitude: null,
    longitude: null,
    cnpj: row.cnpj,
    attributes: { line: String(row.line) },
  };
}

/** Grava as linhas válidas de um CSV em lotes, com progresso e cancelamento entre lotes. */
export async function runImportJob(job: ClaimedJob, deps: SearchJobDeps): Promise<SearchJobOutcome> {
  const { prisma, worker, lockSeconds } = deps;
  const payload = importJobPayloadSchema.safeParse(job.payload);
  const input = z.array(importInputRowSchema).safeParse(job.input);
  if (!payload.success || !input.success) {
    await completeJob(prisma, job.id, worker, "FAILED", null, [{ scope: "job", message: "Dados da importação inválidos" }]);
    return "FAILED";
  }

  const rows = input.data;
  const result: JobResult = { created: 0, updated: 0, merged: 0, duplicateCandidates: 0, skipped: 0, coverage: [] };
  let processed = 0;

  for (let start = 0; start < rows.length; start += BATCH_SIZE) {
    const beat = await heartbeat(prisma, job.id, worker, lockSeconds, { total: rows.length, processed });
    if (beat === null) return "LOST_LOCK";
    if (beat.cancelRequested) {
      await completeJob(prisma, job.id, worker, "CANCELED", result, []);
      return "CANCELED";
    }

    const batch = rows.slice(start, start + BATCH_SIZE);
    try {
      await withUserContext(prisma, job.createdBy, async (tx) => {
        for (const row of batch) {
          const outcome = await upsertCandidate(tx, job.organizationId, job.id, toCandidate(row));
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
      deps.log?.(`[worker] importação ${job.id}: falha ao gravar (${err instanceof Error ? err.name : typeof err})`);
      await completeJob(prisma, job.id, worker, "FAILED", result, [
        { scope: `linhas ${batch[0]?.line ?? "?"}-${batch.at(-1)?.line ?? "?"}`, message: "Não foi possível gravar os leads (verifique o acesso ao workspace)" },
      ]);
      return "FAILED";
    }
    processed += batch.length;
  }

  await heartbeat(prisma, job.id, worker, lockSeconds, { total: rows.length, processed });
  // Linhas rejeitadas na validação não fazem o job falhar: ficam no relatório para download.
  const status = payload.data.rejectedRows > 0 ? "PARTIAL" : "SUCCEEDED";
  await completeJob(prisma, job.id, worker, status, result, []);
  return status;
}

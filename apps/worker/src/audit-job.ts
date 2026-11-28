import { auditJobPayloadSchema, type AuditJobResult } from "@prospect-ai/contracts";
import { withUserContext, type Prisma } from "@prospect-ai/db";
import { AUDIT_METHODOLOGY_VERSION, STRUCTURAL_SIGNAL_TTL_DAYS } from "@prospect-ai/domain";
import { auditSite, type Fetcher } from "@prospect-ai/providers";
import { completeJob, heartbeat, type ClaimedJob, type FinalStatus } from "./queue.js";
import type { SearchJobDeps, SearchJobOutcome } from "./search-job.js";

export interface AuditDeps extends SearchJobDeps {
  /** Cliente HTTP seguro (ADR-008); injetável nos testes. */
  readonly auditFetcher: Fetcher;
  /** Intervalo entre sites, para não sobrecarregar ninguém. */
  readonly auditDelayMs?: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Audita os sites dos leads do job, um por vez, gravando evidências DETECTED/INCONCLUSIVE
 * (revisão humana no E06) no contexto do usuário que criou o job.
 */
export async function runAuditJob(job: ClaimedJob, deps: AuditDeps): Promise<SearchJobOutcome> {
  const { prisma, worker, lockSeconds } = deps;
  const payload = auditJobPayloadSchema.safeParse(job.payload);
  if (!payload.success) {
    await completeJob(prisma, job.id, worker, "FAILED", null, [{ scope: "job", message: "Parâmetros da auditoria inválidos" }]);
    return "FAILED";
  }

  const leadIds = payload.data.leadIds;
  const result: AuditJobResult = { audited: 0, inconclusive: 0, skippedNoWebsite: 0, evidences: 0 };
  const finish = (status: FinalStatus) =>
    completeJob(prisma, job.id, worker, status, result as unknown as Parameters<typeof completeJob>[4], []);

  for (const [index, leadId] of leadIds.entries()) {
    const beat = await heartbeat(prisma, job.id, worker, lockSeconds, { total: leadIds.length, processed: index });
    if (beat === null) return "LOST_LOCK";
    if (beat.cancelRequested) {
      await finish("CANCELED");
      return "CANCELED";
    }

    try {
      const lead = await withUserContext(prisma, job.createdBy, (tx) =>
        tx.lead.findFirst({ where: { id: leadId, organizationId: job.organizationId }, select: { website: true } }),
      );
      if (!lead?.website) {
        result.skippedNoWebsite++;
        continue;
      }

      if (index > 0) await sleep(deps.auditDelayMs ?? 1000);
      const drafts = await auditSite(lead.website, deps.auditFetcher);
      const observedAt = new Date();
      const expiresAt = new Date(observedAt.getTime() + STRUCTURAL_SIGNAL_TTL_DAYS * DAY_MS);

      await withUserContext(prisma, job.createdBy, (tx) =>
        tx.evidence.createMany({
          data: drafts.map((draft) => ({
            organizationId: job.organizationId,
            leadId,
            signalCode: draft.signalCode,
            sourceUrl: draft.sourceUrl,
            observedValue: draft.observedValue as Prisma.InputJsonObject,
            status: draft.status,
            methodologyVersion: AUDIT_METHODOLOGY_VERSION,
            observedAt,
            expiresAt,
            jobId: job.id,
          })),
        }),
      );
      result.evidences += drafts.length;
      const reachable = drafts.find((d) => d.signalCode === "SITE_REACHABLE");
      if (reachable?.status === "DETECTED") result.audited++;
      else result.inconclusive++;
    } catch (err) {
      deps.log?.(`[worker] auditoria ${job.id}: falha ao gravar (${err instanceof Error ? err.name : typeof err})`);
      await completeJob(prisma, job.id, worker, "FAILED", result as unknown as Parameters<typeof completeJob>[4], [
        { scope: `lead ${leadId}`, message: "Não foi possível gravar as evidências (verifique o acesso ao workspace)" },
      ]);
      return "FAILED";
    }
  }

  await heartbeat(prisma, job.id, worker, lockSeconds, { total: leadIds.length, processed: leadIds.length });
  await finish("SUCCEEDED");
  return "SUCCEEDED";
}

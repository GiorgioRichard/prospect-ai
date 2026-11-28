import { randomUUID } from "node:crypto";
import { auditJobPayloadSchema, type AuditJobResult } from "@prospect-ai/contracts";
import { withUserContext, type Prisma } from "@prospect-ai/db";
import { AUDIT_METHODOLOGY_VERSION, STRUCTURAL_SIGNAL_TTL_DAYS, conflictsWithVerified } from "@prospect-ai/domain";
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
  const result: AuditJobResult = { audited: 0, inconclusive: 0, skippedNoWebsite: 0, evidences: 0, conflicts: 0 };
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

      const conflicts = await withUserContext(prisma, job.createdBy, async (tx) => {
        // Última evidência verificada e vigente de cada sinal: se a nova a contradiz, vai para revisão.
        const verified = await tx.evidence.findMany({
          where: { organizationId: job.organizationId, leadId, status: "HUMAN_VERIFIED", expiresAt: { gt: observedAt } },
          orderBy: [{ observedAt: "desc" }, { id: "desc" }],
          select: { id: true, signalCode: true, observedValue: true, observedAt: true },
        });
        const verifiedBySignal = new Map<string, (typeof verified)[number]>();
        for (const v of verified) if (!verifiedBySignal.has(v.signalCode)) verifiedBySignal.set(v.signalCode, v);

        const rows = drafts.map((draft) => {
          const previous = verifiedBySignal.get(draft.signalCode);
          const conflict =
            previous !== undefined &&
            conflictsWithVerified(draft, { signalCode: draft.signalCode, observedValue: previous.observedValue, status: "HUMAN_VERIFIED" });
          return { id: randomUUID(), draft, conflictWith: conflict ? previous : undefined };
        });

        await tx.evidence.createMany({
          data: rows.map(({ id, draft, conflictWith }) => ({
            id,
            organizationId: job.organizationId,
            leadId,
            signalCode: draft.signalCode,
            sourceUrl: draft.sourceUrl,
            observedValue: draft.observedValue as Prisma.InputJsonObject,
            status: conflictWith ? "PENDING_REVIEW" : draft.status,
            methodologyVersion: AUDIT_METHODOLOGY_VERSION,
            observedAt,
            expiresAt,
            jobId: job.id,
          })),
        });
        const conflicting = rows.filter((r) => r.conflictWith !== undefined);
        if (conflicting.length > 0) {
          await tx.evidenceReview.createMany({
            data: conflicting.map(({ id, conflictWith }) => ({
              organizationId: job.organizationId,
              evidenceId: id,
              reason: "CONFLICT",
              fromStatus: "DETECTED",
              toStatus: "PENDING_REVIEW",
              note: `Contradiz a evidência verificada ${conflictWith?.id ?? ""} (observada em ${conflictWith?.observedAt.toISOString() ?? "?"})`,
            })),
          });
        }
        return conflicting.length;
      });
      result.conflicts += conflicts;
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

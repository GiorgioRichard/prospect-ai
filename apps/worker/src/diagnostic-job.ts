import { createHash } from "node:crypto";
import { diagnosticJobPayloadSchema, type DiagnosticJobResult } from "@prospect-ai/contracts";
import { withUserContext, type Prisma } from "@prospect-ai/db";
import { buildDiagnosticContent, checkSelection, type EvidenceStatus, type SignalCode } from "@prospect-ai/domain";
import { renderDiagnosticPdf } from "./pdf.js";
import { completeJob, heartbeat, type ClaimedJob } from "./queue.js";
import type { SearchJobDeps, SearchJobOutcome } from "./search-job.js";

/**
 * Gera o PDF de uma versão do diagnóstico (E10; ADR-010), no contexto de quem pediu (RLS).
 * Revalida as evidências: se alguma deixou de ser válida desde o pedido, a versão falha.
 */
export async function runDiagnosticJob(job: ClaimedJob, deps: SearchJobDeps): Promise<SearchJobOutcome> {
  const { prisma, worker, lockSeconds } = deps;
  const payload = diagnosticJobPayloadSchema.safeParse(job.payload);
  const ctx = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) => withUserContext(prisma, job.createdBy, fn);
  const fail = async (message: string, versionId?: string) => {
    if (versionId) {
      await ctx((tx) =>
        tx.diagnosticVersion.updateMany({
          where: { id: versionId, organizationId: job.organizationId, status: "PENDING" },
          data: { status: "FAILED" },
        }),
      ).catch(() => undefined);
    }
    await completeJob(prisma, job.id, worker, "FAILED", null, [{ scope: "job", message }]);
    return "FAILED" as const;
  };
  if (!payload.success) return fail("Parâmetros do diagnóstico inválidos");
  const { versionId } = payload.data;

  if ((await heartbeat(prisma, job.id, worker, lockSeconds, { total: 1, processed: 0 })) === null) return "LOST_LOCK";

  const data = await ctx(async (tx) => {
    const version = await tx.diagnosticVersion.findFirst({
      where: { id: versionId, organizationId: job.organizationId },
      select: {
        version: true,
        status: true,
        evidenceIds: true,
        diagnostic: {
          select: {
            leadId: true,
            lead: { select: { name: true, website: true, domain: true, municipality: { select: { name: true, uf: true } } } },
          },
        },
      },
    });
    if (!version) return null;
    const organization = await tx.organization.findUnique({ where: { id: job.organizationId }, select: { name: true } });
    const evidences = await tx.evidence.findMany({
      where: { organizationId: job.organizationId, id: { in: version.evidenceIds } },
      select: {
        id: true,
        leadId: true,
        signalCode: true,
        observedValue: true,
        status: true,
        sourceUrl: true,
        methodologyVersion: true,
        observedAt: true,
        expiresAt: true,
        verifiedAt: true,
      },
    });
    return { version, organization, evidences };
  }).catch(() => null);
  if (!data) return fail("Versão do diagnóstico não encontrada (verifique o acesso ao workspace)", versionId);
  if (data.version.status !== "PENDING") {
    await completeJob(prisma, job.id, worker, "SUCCEEDED", null, []);
    return "SUCCEEDED";
  }

  const now = new Date();
  const evidences = data.evidences.map((e) => ({ ...e, signalCode: e.signalCode as SignalCode, status: e.status as EvidenceStatus }));
  const check = checkSelection(data.version.diagnostic.leadId, data.version.evidenceIds, evidences, now);
  if (!check.ok) return fail(`${check.reason}. Gere uma nova versão.`, versionId);

  const lead = data.version.diagnostic.lead;
  const content = buildDiagnosticContent({
    workspaceName: data.organization?.name ?? "Prospect AI",
    leadName: lead.name,
    city: lead.municipality ? `${lead.municipality.name}/${lead.municipality.uf.trim()}` : null,
    website: lead.domain ?? lead.website,
    version: data.version.version,
    generatedAt: now,
    evidences,
  });

  let pdf: Buffer;
  try {
    pdf = await renderDiagnosticPdf(content);
  } catch (err) {
    deps.log?.(`[worker] diagnóstico ${job.id}: falha ao montar PDF (${err instanceof Error ? err.name : typeof err})`);
    return fail("Não foi possível montar o PDF", versionId);
  }
  const sha = createHash("sha256").update(pdf).digest("hex");

  const saved = await ctx((tx) =>
    tx.diagnosticVersion.updateMany({
      where: { id: versionId, organizationId: job.organizationId, status: "PENDING" },
      data: {
        status: "READY",
        content: content as unknown as Prisma.InputJsonObject,
        pdf: new Uint8Array(pdf),
        pdfSha256: sha,
        pdfBytes: pdf.length,
        readyAt: now,
      },
    }),
  ).catch(() => null);
  if (!saved || saved.count !== 1) return fail("Não foi possível gravar o PDF", versionId);

  const result: DiagnosticJobResult = { versionId, version: data.version.version, issues: content.issues, pdfBytes: pdf.length };
  await heartbeat(prisma, job.id, worker, lockSeconds, { total: 1, processed: 1 });
  await completeJob(prisma, job.id, worker, "SUCCEEDED", result as unknown as Parameters<typeof completeJob>[4], []);
  return "SUCCEEDED";
}

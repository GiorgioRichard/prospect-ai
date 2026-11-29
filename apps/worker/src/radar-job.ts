import { radarJobPayloadSchema, type RadarJobResult } from "@prospect-ai/contracts";
import { withUserContext, type Prisma, type PrismaClient } from "@prospect-ai/db";
import {
  RADAR_MAX_ITEMS,
  RADAR_METHODOLOGY_VERSION,
  bestService,
  compareRadarEntries,
  isScheduledRadarWindow,
  leadContactHashes,
  radarWeekStart,
  scoreLeadService,
  type LeadServiceScore,
  type NicheCode,
  type ServiceCode,
  type SignalCode,
  type ValidEvidence,
} from "@prospect-ai/domain";
import { completeJob, heartbeat, type ClaimedJob } from "./queue.js";
import type { SearchJobDeps, SearchJobOutcome } from "./search-job.js";

const BATCH = 500;

const toJson = (score: LeadServiceScore) => ({
  service: score.service,
  points: score.points,
  scoreClass: score.scoreClass,
  coverage: score.coverage,
  confidence: score.confidence,
  factors: score.factors,
  evidenceIds: [...score.evidenceIds],
  latestEvidenceAt: score.latestEvidenceAt?.toISOString() ?? null,
  action: score.action,
  methodologyVersion: score.methodologyVersion,
});

/**
 * Calcula o radar semanal de um perfil (E07) e grava um snapshot imutável: leads do nicho e da
 * região do perfil, score de cada serviço com evidências válidas, ordenados pelo desempate do
 * SCORING.md, até RADAR_MAX_ITEMS. Tudo no contexto de quem criou o job (RLS).
 */
export async function runRadarJob(job: ClaimedJob, deps: SearchJobDeps & { readonly suppressionKey: string }): Promise<SearchJobOutcome> {
  const { prisma, worker, lockSeconds } = deps;
  const fail = async (message: string) => {
    await completeJob(prisma, job.id, worker, "FAILED", null, [{ scope: "job", message }]);
    return "FAILED" as const;
  };
  const payload = radarJobPayloadSchema.safeParse(job.payload);
  if (!payload.success) return fail("Parâmetros do radar inválidos");

  const ctx = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) => withUserContext(prisma, job.createdBy, fn);

  const setup = await ctx(async (tx) => {
    const run = await tx.radarRun.findFirst({
      where: { organizationId: job.organizationId, jobId: job.id },
      select: { id: true, completedAt: true, candidates: true, itemCount: true },
    });
    const profile = await tx.commercialProfile.findFirst({
      where: { organizationId: job.organizationId, id: payload.data.profileId },
      select: { id: true, name: true, version: true, services: true, niches: true, regions: { select: { municipalityId: true } } },
    });
    return { run, profile };
  }).catch(() => null);
  if (!setup?.run || !setup.profile) return fail("Radar ou perfil não encontrado (verifique o acesso ao workspace)");
  const { run, profile } = setup;
  const result: RadarJobResult = { runId: run.id, candidates: run.candidates, items: run.itemCount };
  if (run.completedAt) {
    await completeJob(prisma, job.id, worker, "SUCCEEDED", result as unknown as Parameters<typeof completeJob>[4], []);
    return "SUCCEEDED";
  }

  const services = profile.services as ServiceCode[];
  const scoringProfile = { niches: profile.niches as NicheCode[], municipalityIds: profile.regions.map((r) => r.municipalityId) };
  const calculatedAt = new Date();
  // Contatos com opt-out não entram em radares novos (RF10; ADR-009).
  const suppressed = await ctx(async (tx) => {
    const rows = await tx.suppression.findMany({ where: { organizationId: job.organizationId }, select: { channel: true, contactHash: true } });
    return new Set(rows.map((row) => `${row.channel}:${row.contactHash}`));
  });
  let excludedSuppressed = 0;
  const entries: { leadId: string; best: LeadServiceScore; all: LeadServiceScore[] }[] = [];

  const total = await ctx((tx) =>
    tx.lead.count({
      where: { organizationId: job.organizationId, niche: { in: scoringProfile.niches }, municipalityId: { in: scoringProfile.municipalityIds } },
    }),
  );
  let cursor: string | undefined;
  let processed = 0;
  for (;;) {
    const beat = await heartbeat(prisma, job.id, worker, lockSeconds, { total, processed });
    if (beat === null) return "LOST_LOCK";
    if (beat.cancelRequested) {
      await completeJob(prisma, job.id, worker, "CANCELED", null, []);
      return "CANCELED";
    }
    const batch = await ctx(async (tx) => {
      const leads = await tx.lead.findMany({
        where: {
          organizationId: job.organizationId,
          niche: { in: scoringProfile.niches },
          municipalityId: { in: scoringProfile.municipalityIds },
        },
        orderBy: { id: "asc" },
        take: BATCH,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        select: { id: true, niche: true, municipalityId: true, website: true, phone: true, email: true },
      });
      const evidences =
        leads.length === 0
          ? []
          : await tx.evidence.findMany({
              where: {
                organizationId: job.organizationId,
                leadId: { in: leads.map((l) => l.id) },
                status: "HUMAN_VERIFIED",
                OR: [{ expiresAt: null }, { expiresAt: { gt: calculatedAt } }],
              },
              select: { id: true, leadId: true, signalCode: true, observedValue: true, observedAt: true },
            });
      return { leads, evidences };
    });
    if (batch.leads.length === 0) break;

    const byLead = new Map<string, ValidEvidence[]>();
    for (const e of batch.evidences) {
      byLead.set(e.leadId, [...(byLead.get(e.leadId) ?? []), { ...e, signalCode: e.signalCode as SignalCode }]);
    }
    for (const lead of batch.leads) {
      if (leadContactHashes(deps.suppressionKey, lead).some((h) => suppressed.has(`${h.channel}:${h.hash}`))) {
        excludedSuppressed++;
        continue;
      }
      const scoringLead = { ...lead, niche: lead.niche as NicheCode | null };
      const all = services.map((service) => scoreLeadService(service, scoringLead, scoringProfile, byLead.get(lead.id) ?? []));
      const best = bestService(all);
      if (best) entries.push({ leadId: lead.id, best, all: [best, ...all.filter((s) => s !== best).sort((a, b) => b.points - a.points)] });
    }
    processed += batch.leads.length;
    cursor = batch.leads.at(-1)?.id;
  }

  entries.sort((a, b) =>
    compareRadarEntries(
      { points: a.best.points, coverage: a.best.coverage, latestEvidenceAt: a.best.latestEvidenceAt, leadId: a.leadId },
      { points: b.best.points, coverage: b.best.coverage, latestEvidenceAt: b.best.latestEvidenceAt, leadId: b.leadId },
    ),
  );
  const top = entries.slice(0, RADAR_MAX_ITEMS);

  try {
    await ctx(async (tx) => {
      await tx.radarItem.createMany({
        data: top.map((entry, index) => ({
          organizationId: job.organizationId,
          runId: run.id,
          leadId: entry.leadId,
          rank: index + 1,
          service: entry.best.service,
          points: entry.best.points,
          scoreClass: entry.best.scoreClass,
          coverage: entry.best.coverage,
          confidence: entry.best.confidence,
          factors: entry.best.factors as unknown as Prisma.InputJsonObject,
          evidenceIds: [...entry.best.evidenceIds],
          action: entry.best.action,
          latestEvidenceAt: entry.best.latestEvidenceAt,
          services: entry.all.map(toJson) as unknown as Prisma.InputJsonArray,
        })),
      });
      await tx.radarRun.update({
        where: { id: run.id },
        data: {
          candidates: entries.length,
          itemCount: top.length,
          completedAt: new Date(),
          profileSnapshot: {
            name: profile.name,
            version: profile.version,
            services,
            niches: scoringProfile.niches,
            municipalityIds: scoringProfile.municipalityIds,
            calculatedAt: calculatedAt.toISOString(),
            excludedSuppressed,
            methodologyVersion: RADAR_METHODOLOGY_VERSION,
          },
        },
      });
    });
  } catch (err) {
    deps.log?.(`[worker] radar ${job.id}: falha ao gravar (${err instanceof Error ? err.name : typeof err})`);
    return fail("Não foi possível gravar o radar");
  }

  result.candidates = entries.length;
  result.items = top.length;
  await heartbeat(prisma, job.id, worker, lockSeconds, { total, processed: total });
  await completeJob(prisma, job.id, worker, "SUCCEEDED", result as unknown as Parameters<typeof completeJob>[4], []);
  return "SUCCEEDED";
}

/** Cria os radares da semana que faltam (a partir de segunda às 6h, São Paulo). */
export async function enqueueWeeklyRadars(prisma: PrismaClient, now: Date = new Date()): Promise<number> {
  if (!isScheduledRadarWindow(now)) return 0;
  const week = radarWeekStart(now);
  const rows = await prisma.$queryRaw<{ n: number }[]>`SELECT app.enqueue_weekly_radars(${week}::date) AS n`;
  return rows[0]?.n ?? 0;
}

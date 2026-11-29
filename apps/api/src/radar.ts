import { createHash } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import {
  createRadarRunBodySchema,
  radarFeedbackBodySchema,
  radarItemListQuerySchema,
  radarRunListQuerySchema,
  serviceScoreSchema,
  type LeadScores,
  type Page,
  type RadarItem,
  type RadarRun,
  type ServiceScoreView,
} from "@prospect-ai/contracts";
import { isUniqueViolation, withUserContext, type PrismaClient, type TenantTx } from "@prospect-ai/db";
import {
  RADAR_METHODOLOGY_VERSION,
  bestService,
  canWrite,
  intentFromStage,
  radarWeekStart,
  scoreLeadService,
  type LeadServiceScore,
  type NicheCode,
  type PipelineStage,
  type ServiceCode,
  type SignalCode,
} from "@prospect-ai/domain";
import { getUserId } from "./auth.js";
import { HttpError } from "./http-error.js";
import { readIdempotencyKey } from "./jobs.js";
import { isSuppressed, suppressionSet } from "./suppression.js";
import { decodeCursor, toPage } from "./pagination.js";
import { requireActorRole } from "./tenant.js";
import { parseInput } from "./validation.js";

const workspaceParamsSchema = z.object({ workspaceId: z.uuid() });
const runParamsSchema = z.object({ workspaceId: z.uuid(), runId: z.uuid() });
const itemParamsSchema = z.object({ workspaceId: z.uuid(), itemId: z.uuid() });
const leadParamsSchema = z.object({ workspaceId: z.uuid(), leadId: z.uuid() });

const RUN_INCLUDE = { job: { select: { status: true } }, profile: { select: { name: true } } } as const;

interface RunRow {
  id: string;
  profileId: string;
  weekStart: Date;
  trigger: string;
  jobId: string;
  methodologyVersion: string;
  candidates: number;
  itemCount: number;
  createdAt: Date;
  completedAt: Date | null;
  job: { status: string };
  profile: { name: string };
}

function toRun(row: RunRow): RadarRun {
  return {
    id: row.id,
    profileId: row.profileId,
    profileName: row.profile.name,
    weekStart: row.weekStart.toISOString().slice(0, 10),
    trigger: row.trigger as RadarRun["trigger"],
    status: row.job.status as RadarRun["status"],
    jobId: row.jobId,
    methodologyVersion: row.methodologyVersion,
    candidates: row.candidates,
    itemCount: row.itemCount,
    createdAt: row.createdAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
  };
}

export function toScoreView(score: LeadServiceScore): ServiceScoreView {
  return {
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
  };
}

async function requireWriter(tx: TenantTx, workspaceId: string, userId: string) {
  const role = await requireActorRole(tx, workspaceId, userId);
  if (!canWrite(role)) throw new HttpError("FORBIDDEN", "Leitores não podem gerar radares nem dar feedback");
}

const hashOf = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

export function createRadarRouter(prisma: PrismaClient, suppressionKey: string): Router {
  const router = Router({ mergeParams: true });

  /**
   * Gera o radar da semana atual do perfil. Idempotente por semana: se já existe execução
   * (manual ou agendada), devolve a mesma (200); senão cria o job RADAR (202).
   */
  router.post("/radar-runs", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const idempotencyKey = readIdempotencyKey(req);
    const { profileId } = parseInput(createRadarRunBodySchema, req.body);
    const weekStart = radarWeekStart(new Date());
    const weekDate = new Date(`${weekStart}T00:00:00Z`);
    const payload = { profileId, weekStart };
    const payloadHash = hashOf(payload);
    const weekKey = { organizationId: workspaceId, profileId, weekStart: weekDate };

    const outcome = await withUserContext(prisma, userId, async (tx) => {
      await requireWriter(tx, workspaceId, userId);
      const profile = await tx.commercialProfile.findFirst({ where: { id: profileId, organizationId: workspaceId }, select: { id: true } });
      if (!profile) throw new HttpError("NOT_FOUND", "Perfil não encontrado");
      const existing = await tx.radarRun.findUnique({ where: { organizationId_profileId_weekStart: weekKey }, include: RUN_INCLUDE });
      if (existing) return { run: existing, created: false };
      const job = await tx.job.create({
        data: { organizationId: workspaceId, type: "RADAR", idempotencyKey, payloadHash, payload, createdBy: userId },
      });
      const run = await tx.radarRun.create({
        data: {
          organizationId: workspaceId,
          profileId,
          weekStart: weekDate,
          trigger: "MANUAL",
          jobId: job.id,
          methodologyVersion: RADAR_METHODOLOGY_VERSION,
          createdBy: userId,
        },
        include: RUN_INCLUDE,
      });
      return { run, created: true };
    }).catch(async (err: unknown) => {
      if (!isUniqueViolation(err)) throw err;
      // Corrida com outra criação: mesma semana, mesma chave ou outro job ativo no workspace.
      const again = await withUserContext(prisma, userId, async (tx) => {
        const run = await tx.radarRun.findUnique({ where: { organizationId_profileId_weekStart: weekKey }, include: RUN_INCLUDE });
        if (run) return run;
        const job = await tx.job.findUnique({
          where: { organizationId_type_idempotencyKey: { organizationId: workspaceId, type: "RADAR", idempotencyKey } },
        });
        if (job && job.payloadHash !== payloadHash) throw new HttpError("CONFLICT", "Idempotency-Key já usada com outros parâmetros");
        return job ? tx.radarRun.findFirst({ where: { organizationId: workspaceId, jobId: job.id }, include: RUN_INCLUDE }) : null;
      });
      if (again) return { run: again, created: false };
      throw new HttpError("CONFLICT", "Já existe uma busca, importação, auditoria ou radar em andamento neste workspace. Aguarde ou cancele-a.");
    });

    res.status(outcome.created ? 202 : 200).json(toRun(outcome.run));
  });

  router.get("/radar-runs", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const query = parseInput(radarRunListQuerySchema, req.query);
    const after = decodeCursor(query.cursor);

    const rows = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      return tx.radarRun.findMany({
        where: { organizationId: workspaceId, ...(query.profileId ? { profileId: query.profileId } : {}) },
        orderBy: [{ weekStart: "desc" }, { createdAt: "desc" }, { id: "desc" }],
        take: query.limit + 1,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
        include: RUN_INCLUDE,
      });
    });
    const page = toPage(rows, query.limit, (row) => row.id);
    const body: Page<RadarRun> = { items: page.items.map(toRun), nextCursor: page.nextCursor };
    res.json(body);
  });

  router.get("/radar-runs/:runId", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, runId } = parseInput(runParamsSchema, req.params);
    const run = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      return tx.radarRun.findFirst({ where: { id: runId, organizationId: workspaceId }, include: RUN_INCLUDE });
    });
    if (!run) throw new HttpError("NOT_FOUND", "Radar não encontrado");
    res.json(toRun(run));
  });

  /** Itens do snapshot, na ordem do radar, com filtros e o feedback da equipe. */
  router.get("/radar-runs/:runId/items", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, runId } = parseInput(runParamsSchema, req.params);
    const query = parseInput(radarItemListQuerySchema, req.query);
    const after = decodeCursor(query.cursor);

    const rows = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      const run = await tx.radarRun.findFirst({ where: { id: runId, organizationId: workspaceId }, select: { id: true } });
      if (!run) return null;
      const suppressed = await suppressionSet(tx, workspaceId);
      const items = await tx.radarItem.findMany({
        where: {
          organizationId: workspaceId,
          runId,
          ...(query.scoreClass ? { scoreClass: query.scoreClass } : {}),
          ...(query.confidence ? { confidence: query.confidence } : {}),
          ...(query.service ? { service: query.service } : {}),
          ...(query.municipalityId ? { lead: { municipalityId: query.municipalityId } } : {}),
        },
        orderBy: { rank: "asc" },
        take: query.limit + 1,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
        include: {
          lead: {
            select: {
              id: true,
              name: true,
              niche: true,
              website: true,
              stage: true,
              email: true,
              phone: true,
              municipality: { select: { id: true, name: true, uf: true } },
            },
          },
          feedback: { select: { userId: true, relevant: true, note: true } },
        },
      });
      return items.map((item) => ({ ...item, blocked: isSuppressed(suppressed, suppressionKey, item.lead) }));
    });
    if (!rows) throw new HttpError("NOT_FOUND", "Radar não encontrado");

    const page = toPage(rows, query.limit, (row) => row.id);
    const items: RadarItem[] = page.items.map((row) => {
      const mine = row.feedback.find((f) => f.userId === userId);
      const services = z.array(serviceScoreSchema).safeParse(row.services);
      const best = services.success ? services.data.find((s) => s.service === row.service) : undefined;
      return {
        id: row.id,
        rank: row.rank,
        service: row.service as ServiceCode,
        points: row.points,
        scoreClass: row.scoreClass as RadarItem["scoreClass"],
        coverage: row.coverage,
        confidence: row.confidence as RadarItem["confidence"],
        factors: best?.factors ?? (row.factors as RadarItem["factors"]),
        evidenceIds: row.evidenceIds,
        latestEvidenceAt: row.latestEvidenceAt?.toISOString() ?? null,
        action: row.action as RadarItem["action"],
        methodologyVersion: best?.methodologyVersion ?? RADAR_METHODOLOGY_VERSION,
        lead: {
          id: row.lead.id,
          name: row.lead.name,
          website: row.lead.website,
          municipality: row.lead.municipality,
          niche: row.lead.niche as NicheCode | null,
        },
        services: services.success ? services.data : [],
        intent: intentFromStage(row.lead.stage as PipelineStage),
        contactBlocked: row.blocked,
        feedback: {
          relevant: row.feedback.filter((f) => f.relevant).length,
          notRelevant: row.feedback.filter((f) => !f.relevant).length,
          mine: mine ? { relevant: mine.relevant, note: mine.note } : null,
        },
      };
    });
    const body: Page<RadarItem> = { items, nextCursor: page.nextCursor };
    res.json(body);
  });

  /** Feedback relevante/não relevante (um por pessoa, pode ser trocado). Não altera os pesos. */
  router.post("/radar-items/:itemId/feedback", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, itemId } = parseInput(itemParamsSchema, req.params);
    const body = parseInput(radarFeedbackBodySchema, req.body);
    const note = body.note && body.note.length > 0 ? body.note : null;

    const feedback = await withUserContext(prisma, userId, async (tx) => {
      await requireWriter(tx, workspaceId, userId);
      const item = await tx.radarItem.findFirst({ where: { id: itemId, organizationId: workspaceId }, select: { id: true } });
      if (!item) throw new HttpError("NOT_FOUND", "Item do radar não encontrado");
      await tx.radarFeedback.upsert({
        where: { itemId_userId: { itemId, userId } },
        create: { organizationId: workspaceId, itemId, userId, relevant: body.relevant, note },
        update: { relevant: body.relevant, note },
      });
      return tx.radarFeedback.findMany({ where: { organizationId: workspaceId, itemId }, select: { userId: true, relevant: true, note: true } });
    });
    const mine = feedback.find((f) => f.userId === userId);
    res.json({
      relevant: feedback.filter((f) => f.relevant).length,
      notRelevant: feedback.filter((f) => !f.relevant).length,
      mine: mine ? { relevant: mine.relevant, note: mine.note } : null,
    });
  });

  /** Score atual do lead em cada perfil, recalculado na leitura com as evidências válidas de agora. */
  router.get("/leads/:leadId/scores", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, leadId } = parseInput(leadParamsSchema, req.params);
    const now = new Date();

    const data = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      const lead = await tx.lead.findFirst({
        where: { id: leadId, organizationId: workspaceId },
        select: { id: true, niche: true, municipalityId: true, website: true, phone: true, email: true },
      });
      if (!lead) return null;
      const [profiles, evidences] = await Promise.all([
        tx.commercialProfile.findMany({
          where: { organizationId: workspaceId },
          orderBy: [{ name: "asc" }, { id: "asc" }],
          select: { id: true, name: true, services: true, niches: true, regions: { select: { municipalityId: true } } },
        }),
        tx.evidence.findMany({
          where: {
            organizationId: workspaceId,
            leadId,
            status: "HUMAN_VERIFIED",
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          },
          select: { id: true, signalCode: true, observedValue: true, observedAt: true },
        }),
      ]);
      return { lead, profiles, evidences };
    });
    if (!data) throw new HttpError("NOT_FOUND", "Lead não encontrado");

    const lead = { ...data.lead, niche: data.lead.niche as NicheCode | null };
    const valid = data.evidences.map((e) => ({ ...e, signalCode: e.signalCode as SignalCode }));
    const body: LeadScores = {
      methodologyVersion: RADAR_METHODOLOGY_VERSION,
      calculatedAt: now.toISOString(),
      profiles: data.profiles.map((p) => {
        const profile = { niches: p.niches as NicheCode[], municipalityIds: p.regions.map((r) => r.municipalityId) };
        const scores = (p.services as ServiceCode[]).map((service) => scoreLeadService(service, lead, profile, valid));
        const best = bestService(scores);
        const ordered = best ? [best, ...scores.filter((s) => s !== best).sort((a, b) => b.points - a.points)] : scores;
        return { profileId: p.id, profileName: p.name, scores: ordered.map(toScoreView) };
      }),
    };
    res.json(body);
  });

  return router;
}


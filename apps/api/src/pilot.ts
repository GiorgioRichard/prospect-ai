import { Router } from "express";
import { z } from "zod";
import {
  pilotCostBodySchema,
  pilotDecisionBodySchema,
  pilotGateBodySchema,
  pilotPlanBodySchema,
  updatePilotPlanBodySchema,
  type PilotCost,
  type PilotGateView,
  type PilotOverview,
  type PilotPlan,
} from "@prospect-ai/contracts";
import { Prisma, isUniqueViolation, withUserContext, type PrismaClient, type TenantTx } from "@prospect-ai/db";
import {
  AUTOMATIC_GATES,
  PILOT_GATES,
  automaticGateStatus,
  canManageMembers,
  computePilotMetricsFromSummary,
  pilotMetricsCsv,
  type GateStatus,
  type NicheCode,
  type PilotDecision,
  type PilotGate,
  type PilotMetrics,
  type PipelineStage,
} from "@prospect-ai/domain";
import { getUserId } from "./auth.js";
import { HttpError } from "./http-error.js";
import { requireActorRole } from "./tenant.js";
import { parseInput } from "./validation.js";

const workspaceParamsSchema = z.object({ workspaceId: z.uuid() });
const planParamsSchema = z.object({ workspaceId: z.uuid(), planId: z.uuid() });
const costParamsSchema = z.object({ workspaceId: z.uuid(), planId: z.uuid(), costId: z.uuid() });
const gateParamsSchema = z.object({ workspaceId: z.uuid(), planId: z.uuid(), gate: z.enum(PILOT_GATES) });

type PlanRow = Prisma.PilotPlanGetPayload<object>;

async function requireManager(tx: TenantTx, workspaceId: string, userId: string) {
  const role = await requireActorRole(tx, workspaceId, userId);
  if (!canManageMembers(role)) throw new HttpError("FORBIDDEN", "Só proprietários e administradores gerenciam o piloto");
}

async function activePlan(tx: TenantTx, workspaceId: string, planId: string) {
  const plan = await tx.pilotPlan.findFirst({ where: { id: planId, organizationId: workspaceId } });
  if (!plan) throw new HttpError("NOT_FOUND", "Piloto não encontrado");
  if (plan.status !== "ACTIVE") throw new HttpError("CONFLICT", "Piloto encerrado não pode mudar");
  return plan;
}

const dateOnly = (d: Date) => d.toISOString().slice(0, 10);

async function toPlan(tx: TenantTx, row: PlanRow): Promise<PilotPlan> {
  const municipalities = await tx.municipality.findMany({
    where: { id: { in: row.municipalityIds } },
    select: { id: true, name: true, uf: true },
    orderBy: { name: "asc" },
  });
  return {
    id: row.id,
    name: row.name,
    segments: row.segments as NicheCode[],
    municipalities: municipalities.map((m) => ({ ...m, uf: m.uf.trim() })),
    startDate: dateOnly(row.startDate),
    endDate: dateOnly(row.endDate),
    targetCompanies: row.targetCompanies,
    precisionTarget: row.precisionTarget,
    sampleTarget: row.sampleTarget,
    status: row.status as PilotPlan["status"],
    version: row.version,
    createdAt: row.createdAt.toISOString(),
  };
}

const toCost = (row: Prisma.PilotCostGetPayload<object>): PilotCost => ({
  id: row.id,
  description: row.description,
  incurredOn: dateOnly(row.incurredOn),
  hours: row.hours,
  hourlyRateCents: row.hourlyRateCents,
  amountCents: row.amountCents,
  createdAt: row.createdAt.toISOString(),
});

interface PilotLeadRow {
  id: string;
  niche: string | null;
  stage: string;
  website: string | null;
  phone: string | null;
  email: string | null;
  street: string | null;
  createdAt: Date;
  providers: string[];
  reachedStages: string[];
  messageSent: boolean;
  lostReason: string | null;
  firstDiagnosticReadyAt: Date | null;
  diagnosticShared: boolean;
  verifiedEvidence: boolean;
}

/**
 * Carrega o resumo por lead do escopo do piloto e calcula as métricas do PRD.
 * Agrega no banco (ADR-011): eventos, revisões e diagnósticos viram poucas colunas por lead,
 * em vez de trazer todos os registros do workspace para a aplicação.
 */
export async function loadPilotMetrics(tx: TenantTx, workspaceId: string, plan: PlanRow): Promise<PilotMetrics> {
  const endOfPeriod = new Date(plan.endDate.getTime() + 86_400_000);
  const ws = Prisma.sql`${workspaceId}::uuid`;
  const pilotLeads = Prisma.sql`
    SELECT l."id", l."niche", l."stage", l."website", l."phone", l."email", l."street", l."createdAt"
      FROM "Lead" l
     WHERE l."organizationId" = ${ws}
       AND l."niche" = ANY (${plan.segments}::text[])
       AND l."municipalityId" = ANY (${plan.municipalityIds}::int[])
       AND l."createdAt" < ${endOfPeriod}`;

  const leads = await tx.$queryRaw<PilotLeadRow[]>`
    WITH pl AS (${pilotLeads}),
    src AS (
      SELECT s."leadId", array_agg(s."provider") AS providers
        FROM "LeadSource" s JOIN pl ON pl."id" = s."leadId"
       WHERE s."organizationId" = ${ws}
       GROUP BY s."leadId"
    ),
    ev AS (
      SELECT e."leadId",
             array_agg(e."payload"->>'to') FILTER (WHERE e."type" = 'STAGE_CHANGED' AND jsonb_typeof(e."payload"->'to') = 'string') AS reached,
             bool_or(e."type" = 'MESSAGE_SENT') AS sent,
             (array_agg(e."payload"->'lostReason' ORDER BY e."createdAt" DESC)
                FILTER (WHERE e."type" = 'STAGE_CHANGED' AND e."payload"->'to' = '"LOST"'::jsonb))[1] AS "lostReason"
        FROM "LeadEvent" e JOIN pl ON pl."id" = e."leadId"
       WHERE e."organizationId" = ${ws} AND e."type" IN ('STAGE_CHANGED', 'MESSAGE_SENT')
       GROUP BY e."leadId"
    ),
    ready AS (
      SELECT d."leadId", min(v."readyAt") AS "readyAt"
        FROM "DiagnosticVersion" v
        JOIN "Diagnostic" d ON d."organizationId" = v."organizationId" AND d."id" = v."diagnosticId"
       WHERE v."organizationId" = ${ws} AND v."status" = 'READY'
       GROUP BY d."leadId"
    ),
    shared AS (
      SELECT DISTINCT d."leadId"
        FROM "DiagnosticShare" sh
        JOIN "DiagnosticVersion" v ON v."organizationId" = sh."organizationId" AND v."id" = sh."versionId"
        JOIN "Diagnostic" d ON d."organizationId" = v."organizationId" AND d."id" = v."diagnosticId"
       WHERE sh."organizationId" = ${ws}
    ),
    verified AS (
      SELECT DISTINCT e."leadId" FROM "Evidence" e
       WHERE e."organizationId" = ${ws} AND e."status" = 'HUMAN_VERIFIED'
    )
    SELECT pl.*,
           coalesce(src.providers, '{}') AS providers,
           coalesce(ev.reached, '{}') AS "reachedStages",
           coalesce(ev.sent, false) AS "messageSent",
           CASE WHEN jsonb_typeof(ev."lostReason") = 'string' THEN ev."lostReason" #>> '{}' END AS "lostReason",
           ready."readyAt" AS "firstDiagnosticReadyAt",
           shared."leadId" IS NOT NULL AS "diagnosticShared",
           verified."leadId" IS NOT NULL AS "verifiedEvidence"
      FROM pl
      LEFT JOIN src ON src."leadId" = pl."id"
      LEFT JOIN ev ON ev."leadId" = pl."id"
      LEFT JOIN ready ON ready."leadId" = pl."id"
      LEFT JOIN shared ON shared."leadId" = pl."id"
      LEFT JOIN verified ON verified."leadId" = pl."id"`;

  // Última decisão humana de cada evidência dos leads do piloto.
  const reviews = await tx.$queryRaw<{ approved: number; rejected: number }[]>`
    WITH pl AS (${pilotLeads})
    SELECT count(*) FILTER (WHERE d."decision" = 'APPROVE')::int AS approved,
           count(*) FILTER (WHERE d."decision" IS DISTINCT FROM 'APPROVE')::int AS rejected
      FROM (
        SELECT DISTINCT ON (r."evidenceId") r."decision"
          FROM "EvidenceReview" r
          JOIN "Evidence" e ON e."organizationId" = r."organizationId" AND e."id" = r."evidenceId"
          JOIN pl ON pl."id" = e."leadId"
         WHERE r."organizationId" = ${ws} AND r."reason" = 'HUMAN'
         ORDER BY r."evidenceId", r."createdAt" DESC, r."id" DESC
      ) d`;
  const suppressionCount = await tx.suppression.count({ where: { organizationId: workspaceId } });
  const cost = await tx.pilotCost.aggregate({ where: { organizationId: workspaceId, planId: plan.id }, _sum: { amountCents: true } });

  return computePilotMetricsFromSummary({
    segments: plan.segments as NicheCode[],
    targetCompanies: plan.targetCompanies,
    precisionTarget: plan.precisionTarget,
    sampleTarget: plan.sampleTarget,
    leads: leads.map((l) => ({ ...l, niche: l.niche as NicheCode | null, stage: l.stage as PipelineStage })),
    reviews: reviews[0] ?? { approved: 0, rejected: 0 },
    suppressionCount,
    costCents: cost._sum.amountCents ?? 0,
  });
}

async function gatesOf(tx: TenantTx, workspaceId: string, planId: string, metrics: PilotMetrics): Promise<PilotGateView[]> {
  const checks = await tx.pilotGateCheck.findMany({ where: { organizationId: workspaceId, planId } });
  const byGate = new Map(checks.map((c) => [c.gate, c]));
  return PILOT_GATES.map((gate) => {
    if (AUTOMATIC_GATES.has(gate)) {
      return {
        gate,
        automatic: true,
        status: automaticGateStatus(gate as "G3_PRECISION" | "G4_JOURNEY", metrics),
        note: null,
        checkedBy: null,
        checkedAt: null,
      };
    }
    const c = byGate.get(gate);
    return {
      gate,
      automatic: false,
      status: (c?.status as GateStatus | undefined) ?? "PENDING",
      note: c?.note ?? null,
      checkedBy: c?.checkedBy ?? null,
      checkedAt: c?.checkedAt.toISOString() ?? null,
    };
  });
}

export function createPilotRouter(prisma: PrismaClient): Router {
  const router = Router({ mergeParams: true });

  /** Piloto ativo (ou o último encerrado) com métricas, custos, gates e decisão. */
  router.get("/pilot", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const body = await withUserContext(prisma, userId, async (tx): Promise<PilotOverview> => {
      await requireActorRole(tx, workspaceId, userId);
      const plan =
        (await tx.pilotPlan.findFirst({ where: { organizationId: workspaceId, status: "ACTIVE" } })) ??
        (await tx.pilotPlan.findFirst({ where: { organizationId: workspaceId }, orderBy: { createdAt: "desc" } }));
      if (!plan) return { plan: null, metrics: null, costs: [], gates: [], decision: null };
      const decision = await tx.pilotDecision.findFirst({ where: { organizationId: workspaceId, planId: plan.id } });
      const costs = await tx.pilotCost.findMany({ where: { organizationId: workspaceId, planId: plan.id }, orderBy: { incurredOn: "desc" } });
      if (decision) {
        // Encerrado: mostra o snapshot congelado na decisão.
        const snapshot = decision.metrics as unknown as PilotMetrics;
        return {
          plan: await toPlan(tx, plan),
          metrics: snapshot,
          costs: costs.map(toCost),
          gates: decision.gates as unknown as PilotGateView[],
          decision: {
            id: decision.id,
            decision: decision.decision as PilotDecision,
            justification: decision.justification,
            metrics: snapshot,
            gates: decision.gates as unknown as PilotGateView[],
            decidedBy: decision.decidedBy,
            decidedAt: decision.decidedAt.toISOString(),
          },
        };
      }
      const metrics = await loadPilotMetrics(tx, workspaceId, plan);
      return {
        plan: await toPlan(tx, plan),
        metrics,
        costs: costs.map(toCost),
        gates: await gatesOf(tx, workspaceId, plan.id, metrics),
        decision: null,
      };
    });
    res.json(body);
  });

  router.post("/pilot", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const body = parseInput(pilotPlanBodySchema, req.body);
    const plan = await withUserContext(prisma, userId, async (tx) => {
      await requireManager(tx, workspaceId, userId);
      const row = await tx.pilotPlan.create({
        data: {
          organizationId: workspaceId,
          name: body.name,
          segments: body.segments,
          municipalityIds: body.municipalityIds,
          startDate: new Date(`${body.startDate}T00:00:00Z`),
          endDate: new Date(`${body.endDate}T00:00:00Z`),
          targetCompanies: body.targetCompanies,
          precisionTarget: body.precisionTarget,
          sampleTarget: body.sampleTarget,
          createdBy: userId,
        },
      });
      return toPlan(tx, row);
    }).catch((err: unknown) => {
      if (isUniqueViolation(err)) throw new HttpError("CONFLICT", "Já existe um piloto ativo; registre a decisão dele antes de começar outro");
      throw err;
    });
    res.status(201).json(plan);
  });

  router.patch("/pilot/:planId", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, planId } = parseInput(planParamsSchema, req.params);
    const body = parseInput(updatePilotPlanBodySchema, req.body);
    const plan = await withUserContext(prisma, userId, async (tx) => {
      await requireManager(tx, workspaceId, userId);
      const current = await activePlan(tx, workspaceId, planId);
      const start = body.startDate ?? dateOnly(current.startDate);
      const end = body.endDate ?? dateOnly(current.endDate);
      if (end < start) throw new HttpError("INVALID_INPUT", "O fim deve ser depois do início");
      const updated = await tx.pilotPlan.updateMany({
        where: { id: planId, organizationId: workspaceId, version: body.expectedVersion, status: "ACTIVE" },
        data: {
          ...(body.name ? { name: body.name } : {}),
          ...(body.segments ? { segments: body.segments } : {}),
          ...(body.municipalityIds ? { municipalityIds: body.municipalityIds } : {}),
          startDate: new Date(`${start}T00:00:00Z`),
          endDate: new Date(`${end}T00:00:00Z`),
          ...(body.targetCompanies !== undefined ? { targetCompanies: body.targetCompanies } : {}),
          ...(body.precisionTarget !== undefined ? { precisionTarget: body.precisionTarget } : {}),
          ...(body.sampleTarget !== undefined ? { sampleTarget: body.sampleTarget } : {}),
          version: { increment: 1 },
        },
      });
      if (updated.count === 0) throw new HttpError("CONFLICT", "O piloto foi alterado por outra pessoa; recarregue");
      return toPlan(tx, await tx.pilotPlan.findFirstOrThrow({ where: { id: planId, organizationId: workspaceId } }));
    });
    res.json(plan);
  });

  router.post("/pilot/:planId/costs", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, planId } = parseInput(planParamsSchema, req.params);
    const body = parseInput(pilotCostBodySchema, req.body);
    const amountCents =
      body.amountCents ?? Math.round((body.hours ?? 0) * (body.hourlyRateCents ?? 0));
    const row = await withUserContext(prisma, userId, async (tx) => {
      await requireManager(tx, workspaceId, userId);
      await activePlan(tx, workspaceId, planId);
      return tx.pilotCost.create({
        data: {
          organizationId: workspaceId,
          planId,
          description: body.description,
          incurredOn: new Date(`${body.incurredOn}T00:00:00Z`),
          hours: body.hours ?? null,
          hourlyRateCents: body.hourlyRateCents ?? null,
          amountCents,
          createdBy: userId,
        },
      });
    });
    res.status(201).json(toCost(row));
  });

  router.delete("/pilot/:planId/costs/:costId", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, planId, costId } = parseInput(costParamsSchema, req.params);
    await withUserContext(prisma, userId, async (tx) => {
      await requireManager(tx, workspaceId, userId);
      await activePlan(tx, workspaceId, planId);
      const deleted = await tx.pilotCost.deleteMany({ where: { id: costId, planId, organizationId: workspaceId } });
      if (deleted.count === 0) throw new HttpError("NOT_FOUND", "Custo não encontrado");
    });
    res.status(204).end();
  });

  /** Registra a verificação manual de um gate (com nota de evidência). G3 e G4 são automáticos. */
  router.put("/pilot/:planId/gates/:gate", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, planId, gate } = parseInput(gateParamsSchema, req.params);
    const body = parseInput(pilotGateBodySchema, req.body);
    if (AUTOMATIC_GATES.has(gate)) throw new HttpError("INVALID_INPUT", "Este gate é calculado pelo sistema");
    const view = await withUserContext(prisma, userId, async (tx) => {
      await requireManager(tx, workspaceId, userId);
      await activePlan(tx, workspaceId, planId);
      const row = await tx.pilotGateCheck.upsert({
        where: { planId_gate: { planId, gate } },
        create: { organizationId: workspaceId, planId, gate, status: body.status, note: body.note, checkedBy: userId },
        update: { status: body.status, note: body.note, checkedBy: userId, checkedAt: new Date() },
      });
      const result: PilotGateView = {
        gate: row.gate as PilotGate,
        automatic: false,
        status: row.status as GateStatus,
        note: row.note,
        checkedBy: row.checkedBy,
        checkedAt: row.checkedAt.toISOString(),
      };
      return result;
    });
    res.json(view);
  });

  /** Decisão go/no-go: congela métricas e gates e encerra o piloto (imutável). */
  router.post("/pilot/:planId/decision", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, planId } = parseInput(planParamsSchema, req.params);
    const body = parseInput(pilotDecisionBodySchema, req.body);
    const decision = await withUserContext(prisma, userId, async (tx) => {
      await requireManager(tx, workspaceId, userId);
      const plan = await activePlan(tx, workspaceId, planId);
      const metrics = await loadPilotMetrics(tx, workspaceId, plan);
      const gates = await gatesOf(tx, workspaceId, planId, metrics);
      if (body.decision === "GO" && gates.some((g) => g.status !== "PASS")) {
        throw new HttpError("INVALID_INPUT", "Para seguir (go), todos os gates precisam estar aprovados; registre no-go ou iterar");
      }
      const row = await tx.pilotDecision.create({
        data: {
          organizationId: workspaceId,
          planId,
          decision: body.decision,
          justification: body.justification,
          metrics: metrics as unknown as Prisma.InputJsonObject,
          gates: gates as unknown as Prisma.InputJsonArray,
          decidedBy: userId,
        },
      });
      await tx.pilotPlan.updateMany({ where: { id: planId, organizationId: workspaceId, status: "ACTIVE" }, data: { status: "CLOSED" } });
      return row;
    });
    res.status(201).json({ id: decision.id, decision: decision.decision, decidedAt: decision.decidedAt.toISOString() });
  });

  /** CSV das métricas (separador ;, sem fórmulas). */
  router.get("/pilot/:planId/metrics.csv", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, planId } = parseInput(planParamsSchema, req.params);
    const metrics = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      const plan = await tx.pilotPlan.findFirst({ where: { id: planId, organizationId: workspaceId } });
      if (!plan) throw new HttpError("NOT_FOUND", "Piloto não encontrado");
      const decision = await tx.pilotDecision.findFirst({ where: { organizationId: workspaceId, planId } });
      return decision ? (decision.metrics as unknown as PilotMetrics) : loadPilotMetrics(tx, workspaceId, plan);
    });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="metricas-piloto.csv"');
    res.setHeader("Cache-Control", "no-store");
    res.send(`${String.fromCharCode(0xfeff)}${pilotMetricsCsv(metrics)}`);
  });

  return router;
}

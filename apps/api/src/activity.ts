import { Router } from "express";
import { z } from "zod";
import { activityQuerySchema, type Activity } from "@prospect-ai/contracts";
import { Prisma, withUserContext, type PrismaClient } from "@prospect-ai/db";
import { fillActivityWeeks, lastWeekStarts, type ActivityMetric } from "@prospect-ai/domain";
import { getUserId } from "./auth.js";
import { requireActorRole } from "./tenant.js";
import { parseInput } from "./validation.js";

const workspaceParamsSchema = z.object({ workspaceId: z.uuid() });

/** Etapa de destino no histórico → indicador da semana. */
const STAGE_METRIC: Readonly<Record<string, ActivityMetric>> = {
  CONTACTED: "contacted",
  REPLIED: "replied",
  WON: "won",
};

/**
 * Atividade semanal da Visão geral: leads criados e leads distintos que entraram em
 * Contatado, Respondeu e Cliente por semana (UTC, segunda-feira; as colunas `timestamp` guardam UTC). Leitura para qualquer membro;
 * RLS limita ao workspace.
 */
export function createActivityRouter(prisma: PrismaClient): Router {
  const router = Router({ mergeParams: true });

  router.get("/activity", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const { weeks } = parseInput(activityQuerySchema, req.query);
    const starts = lastWeekStarts(new Date(), weeks);
    const since = new Date(`${starts[0]}T00:00:00.000Z`);

    const rows = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      const created = await tx.$queryRaw<{ week: Date; n: number }[]>`
        SELECT date_trunc('week', l."createdAt") AS week, count(*)::int AS n
          FROM "Lead" l
         WHERE l."organizationId" = ${workspaceId}::uuid AND l."createdAt" >= ${since}
         GROUP BY 1`;
      const moved = await tx.$queryRaw<{ week: Date; stage: string; n: number }[]>`
        SELECT date_trunc('week', e."createdAt") AS week, e."payload"->>'to' AS stage,
               count(DISTINCT e."leadId")::int AS n
          FROM "LeadEvent" e
         WHERE e."organizationId" = ${workspaceId}::uuid AND e."createdAt" >= ${since}
           AND e."type" = 'STAGE_CHANGED' AND e."payload"->>'to' IN (${Prisma.join(Object.keys(STAGE_METRIC))})
         GROUP BY 1, 2`;
      const day = (d: Date) => new Date(d).toISOString().slice(0, 10);
      return [
        ...created.map((r) => ({ week: day(r.week), metric: "newLeads" as const, n: r.n })),
        ...moved.flatMap((r) => {
          const metric = STAGE_METRIC[r.stage];
          return metric ? [{ week: day(r.week), metric, n: r.n }] : [];
        }),
      ];
    });

    const body: Activity = { weeks: fillActivityWeeks(starts, rows) };
    res.json(body);
  });

  return router;
}

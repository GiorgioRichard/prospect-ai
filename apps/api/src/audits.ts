import { createHash } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { AUDIT_LIMITS, bulkAuditBodySchema } from "@prospect-ai/contracts";
import type { PrismaClient, TenantTx } from "@prospect-ai/db";
import { canWrite } from "@prospect-ai/domain";
import { getUserId } from "./auth.js";
import { HttpError } from "./http-error.js";
import { createJobIdempotent, readIdempotencyKey, toJob } from "./jobs.js";
import { requireActorRole } from "./tenant.js";
import { parseInput } from "./validation.js";

const workspaceParamsSchema = z.object({ workspaceId: z.uuid() });
const leadParamsSchema = z.object({ workspaceId: z.uuid(), leadId: z.uuid() });
const JOB_TYPE = "AUDIT";
const DAY_MS = 24 * 60 * 60 * 1000;

async function requireWriter(tx: TenantTx, workspaceId: string, userId: string) {
  const role = await requireActorRole(tx, workspaceId, userId);
  if (!canWrite(role)) throw new HttpError("FORBIDDEN", "Leitores não podem iniciar auditorias");
}

const hashOf = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

export function createAuditsRouter(prisma: PrismaClient): Router {
  const router = Router({ mergeParams: true });

  /** Audita o site de um lead (ADR-008: executado no worker com cliente seguro). */
  router.post("/leads/:leadId/audits", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, leadId } = parseInput(leadParamsSchema, req.params);
    const idempotencyKey = readIdempotencyKey(req);
    const payload = { leadIds: [leadId] };

    const job = await createJobIdempotent(
      prisma,
      userId,
      { organizationId: workspaceId, type: JOB_TYPE, idempotencyKey },
      hashOf(payload),
      async (tx) => {
        await requireWriter(tx, workspaceId, userId);
        const lead = await tx.lead.findFirst({ where: { id: leadId, organizationId: workspaceId }, select: { website: true } });
        if (!lead) throw new HttpError("NOT_FOUND", "Lead não encontrado");
        if (!lead.website) throw new HttpError("INVALID_INPUT", "Este lead não tem site para auditar");
        return { payload };
      },
    );
    res.status(202).json(toJob(job));
  });

  /** Audita em lote leads com site que não foram auditados nos últimos 7 dias. */
  router.post("/audits", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const idempotencyKey = readIdempotencyKey(req);
    const body = parseInput(bulkAuditBodySchema, req.body ?? {});

    // A seleção acontece na criação; o hash usa só o pedido para a mesma chave devolver o mesmo job.
    const job = await createJobIdempotent(
      prisma,
      userId,
      { organizationId: workspaceId, type: JOB_TYPE, idempotencyKey },
      hashOf({ bulk: true, limit: body.limit }),
      async (tx) => {
        await requireWriter(tx, workspaceId, userId);
        const since = new Date(Date.now() - AUDIT_LIMITS.skipIfAuditedWithinDays * DAY_MS);
        const leads = await tx.lead.findMany({
          where: {
            organizationId: workspaceId,
            website: { not: null },
            evidences: { none: { methodologyVersion: { startsWith: "audit-" }, observedAt: { gte: since } } },
          },
          orderBy: { createdAt: "asc" },
          take: body.limit,
          select: { id: true },
        });
        if (leads.length === 0) {
          throw new HttpError("INVALID_INPUT", "Nenhum lead com site pendente de auditoria (todos auditados nos últimos 7 dias)");
        }
        return { payload: { leadIds: leads.map((l) => l.id) } };
      },
    );
    res.status(202).json(toJob(job));
  });

  return router;
}

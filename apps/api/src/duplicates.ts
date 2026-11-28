import { Router } from "express";
import { z } from "zod";
import { paginationQuerySchema, type DuplicateCandidate, type Page } from "@prospect-ai/contracts";
import { Prisma, withUserContext, type PrismaClient } from "@prospect-ai/db";
import { canWrite } from "@prospect-ai/domain";
import { getUserId } from "./auth.js";
import { HttpError } from "./http-error.js";
import { LEAD_SELECT, toLead } from "./leads.js";
import { decodeCursor, toPage } from "./pagination.js";
import { requireActorRole } from "./tenant.js";
import { parseInput } from "./validation.js";

const workspaceParamsSchema = z.object({ workspaceId: z.uuid() });
const candidateParamsSchema = z.object({ workspaceId: z.uuid(), candidateId: z.uuid() });

/** SQLSTATE de erros levantados por funções do banco (formato muda entre driver e Prisma). */
function sqlState(err: unknown): string | null {
  if (!(err instanceof Error)) return null;
  const meta = err instanceof Prisma.PrismaClientKnownRequestError ? (err.meta as Record<string, unknown> | undefined) : undefined;
  const direct = typeof meta?.["code"] === "string" ? meta["code"] : null;
  if (direct) return direct;
  const match = /\b(P0002|55000)\b/.exec(`${err.message} ${JSON.stringify(meta ?? {})}`);
  return match?.[1] ?? null;
}

export function createDuplicatesRouter(prisma: PrismaClient): Router {
  const router = Router({ mergeParams: true });

  router.get("/duplicates", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const query = parseInput(paginationQuerySchema, req.query);
    const after = decodeCursor(query.cursor);

    const rows = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      return tx.leadDuplicateCandidate.findMany({
        where: { organizationId: workspaceId, status: "OPEN" },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: query.limit + 1,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
        select: {
          id: true,
          reason: true,
          createdAt: true,
          lead: { select: LEAD_SELECT },
          existingLead: { select: LEAD_SELECT },
        },
      });
    });

    const page = toPage(rows, query.limit, (row) => row.id);
    const body: Page<DuplicateCandidate> = {
      items: page.items.map((row) => ({
        id: row.id,
        reason: row.reason,
        createdAt: row.createdAt.toISOString(),
        lead: toLead(row.lead),
        existingLead: toLead(row.existingLead),
      })),
      nextCursor: page.nextCursor,
    };
    res.json(body);
  });

  /** Junta: mantém o lead mais antigo e remove o duplicado (função app.merge_leads, atômica). */
  router.post("/duplicates/:candidateId/merge", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, candidateId } = parseInput(candidateParamsSchema, req.params);

    const keptLeadId = await withUserContext(prisma, userId, async (tx) => {
      const role = await requireActorRole(tx, workspaceId, userId);
      if (!canWrite(role)) throw new HttpError("FORBIDDEN", "Leitores não podem juntar leads");
      const owned = await tx.leadDuplicateCandidate.count({ where: { id: candidateId, organizationId: workspaceId } });
      if (owned === 0) throw new HttpError("NOT_FOUND", "Possível duplicata não encontrada");
      const rows = await tx.$queryRaw<{ id: string }[]>`SELECT app.merge_leads(${candidateId}::uuid) AS id`;
      return rows[0]?.id ?? null;
    }).catch((err: unknown) => {
      if (err instanceof HttpError) throw err;
      const state = sqlState(err);
      if (state === "P0002") throw new HttpError("NOT_FOUND", "Possível duplicata não encontrada");
      if (state === "55000") throw new HttpError("CONFLICT", "Esta possível duplicata já foi resolvida");
      throw err;
    });
    res.json({ keptLeadId });
  });

  router.post("/duplicates/:candidateId/dismiss", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, candidateId } = parseInput(candidateParamsSchema, req.params);

    await withUserContext(prisma, userId, async (tx) => {
      const role = await requireActorRole(tx, workspaceId, userId);
      if (!canWrite(role)) throw new HttpError("FORBIDDEN", "Leitores não podem descartar sugestões");
      const updated = await tx.leadDuplicateCandidate.updateMany({
        where: { id: candidateId, organizationId: workspaceId, status: "OPEN" },
        data: { status: "DISMISSED" },
      });
      if (updated.count === 0) {
        const exists = await tx.leadDuplicateCandidate.count({ where: { id: candidateId, organizationId: workspaceId } });
        throw exists === 0
          ? new HttpError("NOT_FOUND", "Possível duplicata não encontrada")
          : new HttpError("CONFLICT", "Esta possível duplicata já foi resolvida");
      }
    });
    res.status(204).end();
  });

  return router;
}

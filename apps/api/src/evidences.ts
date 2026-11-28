import { Router } from "express";
import { z } from "zod";
import {
  reviewEvidenceBodySchema,
  reviewQueueQuerySchema,
  type Evidence,
  type EvidenceReview,
  type EvidenceSummary,
  type EvidenceWithReviews,
  type LeadEvidenceHistory,
  type Page,
  type ReviewQueueItem,
} from "@prospect-ai/contracts";
import { Prisma, withUserContext, type PrismaClient, type TenantTx } from "@prospect-ai/db";
import {
  PENDING_STATUSES,
  canWrite,
  checkReview,
  effectiveStatus,
  reviewPrecision,
  type EvidenceStatus,
  type ReviewDecision,
  type ReviewReason,
  type SignalCode,
} from "@prospect-ai/domain";
import { getUserId } from "./auth.js";
import { HttpError } from "./http-error.js";
import { decodeCursor, toPage } from "./pagination.js";
import { requireActorRole } from "./tenant.js";
import { parseInput } from "./validation.js";

const workspaceParamsSchema = z.object({ workspaceId: z.uuid() });
const evidenceParamsSchema = z.object({ workspaceId: z.uuid(), evidenceId: z.uuid() });
const leadParamsSchema = z.object({ workspaceId: z.uuid(), leadId: z.uuid() });

/** Meta do PRD para a amostra revisada. */
const PRECISION_TARGET = { precision: 0.9, sample: 100 } as const;

export const EVIDENCE_SELECT = {
  id: true,
  signalCode: true,
  sourceUrl: true,
  observedValue: true,
  status: true,
  methodologyVersion: true,
  observedAt: true,
  expiresAt: true,
  jobId: true,
  verifiedAt: true,
} as const;

export interface EvidenceRow {
  id: string;
  signalCode: string;
  sourceUrl: string | null;
  observedValue: unknown;
  status: string;
  methodologyVersion: string;
  observedAt: Date;
  expiresAt: Date | null;
  jobId: string | null;
  verifiedAt: Date | null;
}

interface ReviewRow {
  id: string;
  reason: string;
  decision: string | null;
  fromStatus: string;
  toStatus: string;
  note: string | null;
  reviewerId: string | null;
  createdAt: Date;
}

const REVIEW_SELECT = {
  id: true,
  reason: true,
  decision: true,
  fromStatus: true,
  toStatus: true,
  note: true,
  reviewerId: true,
  createdAt: true,
} as const;

/** Converte para o contrato; o estado já considera a validade (vencida = EXPIRED). */
export function toEvidence(row: EvidenceRow, now: Date = new Date()): Evidence {
  return {
    id: row.id,
    signalCode: row.signalCode as SignalCode,
    sourceUrl: row.sourceUrl,
    observedValue: row.observedValue,
    status: effectiveStatus(row.status as EvidenceStatus, row.expiresAt, now),
    methodologyVersion: row.methodologyVersion,
    observedAt: row.observedAt.toISOString(),
    expiresAt: row.expiresAt?.toISOString() ?? null,
    jobId: row.jobId,
    verifiedAt: row.verifiedAt?.toISOString() ?? null,
  };
}

function toReview(row: ReviewRow): EvidenceReview {
  return {
    ...row,
    reason: row.reason as ReviewReason,
    decision: row.decision as ReviewDecision | null,
    fromStatus: row.fromStatus as EvidenceStatus,
    toStatus: row.toStatus as EvidenceStatus,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Pendentes vigentes e mais recentes de cada sinal do lead (o que a fila mostra). */
function pendingFilter(workspaceId: string) {
  return Prisma.sql`
    e."organizationId" = ${workspaceId}::uuid
    AND e."status" IN (${Prisma.join([...PENDING_STATUSES])})
    AND (e."expiresAt" IS NULL OR e."expiresAt" > now())
    AND NOT EXISTS (
      SELECT 1 FROM "Evidence" n
       WHERE n."organizationId" = e."organizationId" AND n."leadId" = e."leadId" AND n."signalCode" = e."signalCode"
         AND (n."observedAt", n."id") > (e."observedAt", e."id"))`;
}

async function hasNewerEvidence(tx: TenantTx, workspaceId: string, row: { leadId: string; signalCode: string; id: string }) {
  const rows = await tx.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM "Evidence" n
     WHERE n."organizationId" = ${workspaceId}::uuid AND n."leadId" = ${row.leadId}::uuid AND n."signalCode" = ${row.signalCode}
       AND (n."observedAt", n."id") > (SELECT c."observedAt", c."id" FROM "Evidence" c WHERE c."id" = ${row.id}::uuid)`;
  return (rows[0]?.n ?? 0) > 0;
}

export function createEvidencesRouter(prisma: PrismaClient): Router {
  const router = Router({ mergeParams: true });

  /** Fila de revisão: evidências pendentes, vigentes e mais recentes de cada sinal. */
  router.get("/evidences", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const query = parseInput(reviewQueueQuerySchema, req.query);
    const after = decodeCursor(query.cursor);

    const rows = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      return tx.$queryRaw<(EvidenceRow & { leadId: string; leadName: string; leadWebsite: string | null })[]>`
        SELECT e."id", e."signalCode", e."sourceUrl", e."observedValue", e."status", e."methodologyVersion",
               e."observedAt", e."expiresAt", e."jobId", e."verifiedAt",
               l."id" AS "leadId", l."name" AS "leadName", l."website" AS "leadWebsite"
          FROM "Evidence" e
          JOIN "Lead" l ON l."organizationId" = e."organizationId" AND l."id" = e."leadId"
         WHERE ${pendingFilter(workspaceId)}
           ${query.signalCode ? Prisma.sql`AND e."signalCode" = ${query.signalCode}` : Prisma.empty}
           ${
             after
               ? Prisma.sql`AND (e."observedAt", e."id") < (SELECT c."observedAt", c."id" FROM "Evidence" c WHERE c."id" = ${after}::uuid)`
               : Prisma.empty
           }
         ORDER BY e."observedAt" DESC, e."id" DESC
         LIMIT ${query.limit + 1}`;
    });

    const page = toPage(rows, query.limit, (row) => row.id);
    const now = new Date();
    const body: Page<ReviewQueueItem> = {
      items: page.items.map((row) => ({
        ...toEvidence(row, now),
        lead: { id: row.leadId, name: row.leadName, website: row.leadWebsite },
      })),
      nextCursor: page.nextCursor,
    };
    res.json(body);
  });

  /** Contagens da fila e precisão da amostra revisada (última decisão humana de cada evidência). */
  router.get("/evidences/summary", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);

    const { queue, decisions } = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      const queue = await tx.$queryRaw<{ pending: number; conflicts: number }[]>`
        SELECT count(*)::int AS pending, count(*) FILTER (WHERE e."status" = 'PENDING_REVIEW')::int AS conflicts
          FROM "Evidence" e WHERE ${pendingFilter(workspaceId)}`;
      const decisions = await tx.$queryRaw<{ decision: string; n: number }[]>`
        SELECT d."decision", count(*)::int AS n FROM (
          SELECT DISTINCT ON (r."evidenceId") r."decision" FROM "EvidenceReview" r
           WHERE r."organizationId" = ${workspaceId}::uuid AND r."reason" = 'HUMAN'
           ORDER BY r."evidenceId", r."createdAt" DESC, r."id" DESC
        ) d GROUP BY d."decision"`;
      return { queue: queue[0], decisions };
    });

    const approved = decisions.find((d) => d.decision === "APPROVE")?.n ?? 0;
    const rejected = decisions.find((d) => d.decision === "REJECT")?.n ?? 0;
    const body: EvidenceSummary = {
      pending: queue?.pending ?? 0,
      conflicts: queue?.conflicts ?? 0,
      approved,
      rejected,
      precision: reviewPrecision(approved, rejected),
      target: PRECISION_TARGET,
    };
    res.json(body);
  });

  /** Aprova ou rejeita (OWNER/ADMIN/MEMBER). Grava a decisão no histórico, que não pode ser editado. */
  router.post("/evidences/:evidenceId/reviews", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, evidenceId } = parseInput(evidenceParamsSchema, req.params);
    const body = parseInput(reviewEvidenceBodySchema, req.body);
    const note = body.note && body.note.length > 0 ? body.note : null;

    const result = await withUserContext(prisma, userId, async (tx) => {
      const role = await requireActorRole(tx, workspaceId, userId);
      if (!canWrite(role)) throw new HttpError("FORBIDDEN", "Leitores não podem revisar evidências");

      const current = await tx.evidence.findFirst({
        where: { id: evidenceId, organizationId: workspaceId },
        select: { ...EVIDENCE_SELECT, leadId: true },
      });
      if (!current) throw new HttpError("NOT_FOUND", "Evidência não encontrada");

      const now = new Date();
      const status = effectiveStatus(current.status as EvidenceStatus, current.expiresAt, now);
      if (status !== body.expectedStatus) {
        throw new HttpError("CONFLICT", "A evidência mudou desde que você abriu a página; recarregue e revise de novo");
      }
      const check = checkReview(status, body.decision, note);
      if (!check.ok) {
        const message = {
          NOT_REVIEWABLE: "Evidências inconclusivas ou expiradas não podem ser revisadas; audite o site de novo",
          NOTE_REQUIRED: "Explique o motivo da rejeição",
          UNCHANGED: "A evidência já está com essa decisão",
        }[check.reason];
        throw new HttpError("INVALID_INPUT", message);
      }
      if (await hasNewerEvidence(tx, workspaceId, current)) {
        throw new HttpError("CONFLICT", "Há uma auditoria mais recente deste sinal; revise a evidência atual");
      }

      // Atualiza só se ninguém mudou o estado no meio do caminho (concorrência otimista).
      const updated = await tx.evidence.updateMany({
        where: { id: evidenceId, organizationId: workspaceId, status: current.status },
        data: { status: check.toStatus, verifiedBy: userId, verifiedAt: now },
      });
      if (updated.count === 0) throw new HttpError("CONFLICT", "A evidência mudou desde que você abriu a página; recarregue");

      await tx.evidenceReview.create({
        data: {
          organizationId: workspaceId,
          evidenceId,
          reason: "HUMAN",
          decision: body.decision,
          fromStatus: current.status,
          toStatus: check.toStatus,
          note,
          reviewerId: userId,
        },
      });

      return tx.evidence.findFirstOrThrow({
        where: { id: evidenceId, organizationId: workspaceId },
        select: { ...EVIDENCE_SELECT, reviews: { select: REVIEW_SELECT, orderBy: [{ createdAt: "asc" }, { id: "asc" }] } },
      });
    });

    const response: EvidenceWithReviews = { ...toEvidence(result), reviews: result.reviews.map(toReview) };
    res.json(response);
  });

  /** Histórico completo de evidências do lead, com as revisões de cada uma. */
  router.get("/leads/:leadId/evidences", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, leadId } = parseInput(leadParamsSchema, req.params);

    const rows = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      const lead = await tx.lead.findFirst({ where: { id: leadId, organizationId: workspaceId }, select: { id: true } });
      if (!lead) return null;
      return tx.evidence.findMany({
        where: { organizationId: workspaceId, leadId },
        orderBy: [{ observedAt: "desc" }, { id: "desc" }],
        take: 500,
        select: { ...EVIDENCE_SELECT, reviews: { select: REVIEW_SELECT, orderBy: [{ createdAt: "asc" }, { id: "asc" }] } },
      });
    });
    if (!rows) throw new HttpError("NOT_FOUND", "Lead não encontrado");

    const now = new Date();
    const body: LeadEvidenceHistory = {
      items: rows.map((row) => ({ ...toEvidence(row, now), reviews: row.reviews.map(toReview) })),
    };
    res.json(body);
  });

  return router;
}

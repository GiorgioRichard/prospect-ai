import { Router } from "express";
import { z } from "zod";
import {
  PIPELINE_COLUMN_LIMIT,
  addNoteBodySchema,
  changeStageBodySchema,
  leadEventListQuerySchema,
  leadEventSchema,
  type LeadEvent,
  type Page,
  type Pipeline,
} from "@prospect-ai/contracts";
import { withUserContext, type PrismaClient, type TenantTx } from "@prospect-ai/db";
import {
  PIPELINE_STAGES,
  canWrite,
  checkStageChange,
  sortWorkTypes,
  stageCancelsFollowUps,
  type NicheCode,
  type PipelineStage,
  type ServiceCode,
} from "@prospect-ai/domain";
import { getUserId } from "./auth.js";
import { HttpError } from "./http-error.js";
import { LEAD_SELECT, toLead } from "./leads.js";
import { decodeCursor, toPage } from "./pagination.js";
import { cancelFollowUps } from "./suppression.js";
import { requireActorRole } from "./tenant.js";
import { parseInput } from "./validation.js";
import { pendingSuggestions } from "./work-types.js";

const workspaceParamsSchema = z.object({ workspaceId: z.uuid() });
const leadParamsSchema = z.object({ workspaceId: z.uuid(), leadId: z.uuid() });

async function requireWriter(tx: TenantTx, workspaceId: string, userId: string) {
  const role = await requireActorRole(tx, workspaceId, userId);
  if (!canWrite(role)) throw new HttpError("FORBIDDEN", "Leitores não podem alterar o pipeline");
}

/** Eventos com payload fora do contrato (versões antigas) são omitidos em vez de quebrar a página. */
function toEvents(rows: { id: string; type: string; actorId: string | null; payload: unknown; createdAt: Date }[]): LeadEvent[] {
  return rows.flatMap((row) => {
    const parsed = leadEventSchema.safeParse({ ...row, createdAt: row.createdAt.toISOString() });
    return parsed.success ? [parsed.data] : [];
  });
}

export function createPipelineRouter(prisma: PrismaClient): Router {
  const router = Router({ mergeParams: true });

  /**
   * Muda a etapa (RF08). Atômico: só atualiza se a versão for a esperada (senão 409) e grava
   * no histórico quem mudou, quando, de/para, motivo e nota.
   */
  router.patch("/leads/:leadId/stage", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, leadId } = parseInput(leadParamsSchema, req.params);
    const body = parseInput(changeStageBodySchema, req.body);
    const note = body.note && body.note.length > 0 ? body.note : null;

    const lead = await withUserContext(prisma, userId, async (tx) => {
      await requireWriter(tx, workspaceId, userId);
      const current = await tx.lead.findFirst({ where: { id: leadId, organizationId: workspaceId }, select: { stage: true, version: true } });
      if (!current) throw new HttpError("NOT_FOUND", "Lead não encontrado");
      if (current.version !== body.expectedVersion) {
        throw new HttpError("CONFLICT", "Este lead foi alterado por outra pessoa; recarregue para ver a etapa atual");
      }
      const from = current.stage as PipelineStage;
      const check = checkStageChange(from, body.stage, body.lostReason ?? null, note);
      if (!check.ok) {
        const message = {
          SAME_STAGE: "O lead já está nessa etapa",
          LOST_REASON_REQUIRED: "Informe o motivo da perda",
          LOST_REASON_NOT_ALLOWED: "Motivo só vale para Perdido",
          NOTE_REQUIRED: "Descreva o motivo",
        }[check.reason];
        throw new HttpError("INVALID_INPUT", message);
      }

      const updated = await tx.lead.updateMany({
        where: { id: leadId, organizationId: workspaceId, version: body.expectedVersion },
        data: { stage: body.stage, version: { increment: 1 } },
      });
      if (updated.count === 0) throw new HttpError("CONFLICT", "Este lead foi alterado por outra pessoa; recarregue para ver a etapa atual");

      if (stageCancelsFollowUps(body.stage)) await cancelFollowUps(tx, workspaceId, [leadId], `STAGE_${body.stage}`);
      await tx.leadEvent.create({
        data: {
          organizationId: workspaceId,
          leadId,
          actorId: userId,
          type: "STAGE_CHANGED",
          payload: { from, to: body.stage, lostReason: body.lostReason ?? null, note },
        },
      });
      return tx.lead.findFirstOrThrow({ where: { id: leadId, organizationId: workspaceId }, select: LEAD_SELECT });
    });
    res.json(toLead(lead));
  });

  /** Anotação livre no histórico do lead. */
  router.post("/leads/:leadId/notes", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, leadId } = parseInput(leadParamsSchema, req.params);
    const body = parseInput(addNoteBodySchema, req.body);

    const event = await withUserContext(prisma, userId, async (tx) => {
      await requireWriter(tx, workspaceId, userId);
      const lead = await tx.lead.findFirst({ where: { id: leadId, organizationId: workspaceId }, select: { id: true } });
      if (!lead) throw new HttpError("NOT_FOUND", "Lead não encontrado");
      return tx.leadEvent.create({
        data: { organizationId: workspaceId, leadId, actorId: userId, type: "NOTE", payload: { text: body.text } },
        select: { id: true, type: true, actorId: true, payload: true, createdAt: true },
      });
    });
    const [parsed] = toEvents([event]);
    res.status(201).json(parsed);
  });

  /** Histórico do lead (mais recente primeiro). */
  router.get("/leads/:leadId/events", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, leadId } = parseInput(leadParamsSchema, req.params);
    const query = parseInput(leadEventListQuerySchema, req.query);
    const after = decodeCursor(query.cursor);

    const rows = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      const lead = await tx.lead.findFirst({ where: { id: leadId, organizationId: workspaceId }, select: { id: true } });
      if (!lead) return null;
      return tx.leadEvent.findMany({
        where: { organizationId: workspaceId, leadId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: query.limit + 1,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
        select: { id: true, type: true, actorId: true, payload: true, createdAt: true },
      });
    });
    if (!rows) throw new HttpError("NOT_FOUND", "Lead não encontrado");
    const page = toPage(rows, query.limit, (row) => row.id);
    const body: Page<LeadEvent> = { items: toEvents(page.items), nextCursor: page.nextCursor };
    res.json(body);
  });

  /** Quadro: contagem por etapa e os mais recentes de cada coluna. */
  router.get("/pipeline", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);

    const data = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      const counts = await tx.lead.groupBy({ by: ["stage"], where: { organizationId: workspaceId }, _count: { _all: true } });
      const columns = await Promise.all(
        PIPELINE_STAGES.map((stage) =>
          tx.lead.findMany({
            where: { organizationId: workspaceId, stage },
            orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
            take: PIPELINE_COLUMN_LIMIT,
            select: {
              id: true,
              name: true,
              stage: true,
              version: true,
              niche: true,
              createdAt: true,
              municipality: { select: { id: true, name: true, uf: true } },
              workTypes: { select: { workType: true } },
              events: {
                where: { type: "STAGE_CHANGED" },
                orderBy: [{ createdAt: "desc" }, { id: "desc" }],
                take: 1,
                select: { createdAt: true },
              },
            },
          }),
        ),
      );
      const suggested = await pendingSuggestions(
        tx,
        workspaceId,
        columns.flat().map((lead) => ({
          id: lead.id,
          niche: lead.niche,
          municipalityId: lead.municipality?.id ?? null,
          workTypeCount: lead.workTypes.length,
        })),
      );
      return { counts, columns, suggested };
    });

    const countOf = new Map(data.counts.map((c) => [c.stage, c._count._all]));
    const body: Pipeline = {
      columns: PIPELINE_STAGES.map((stage, i) => ({
        stage,
        count: countOf.get(stage) ?? 0,
        items: (data.columns[i] ?? []).map((lead) => ({
          id: lead.id,
          name: lead.name,
          stage: lead.stage as PipelineStage,
          version: lead.version,
          niche: lead.niche as NicheCode | null,
          municipality: lead.municipality ? { ...lead.municipality, uf: lead.municipality.uf.trim() } : null,
          stageSince: (lead.events[0]?.createdAt ?? lead.createdAt).toISOString(),
          workTypes: sortWorkTypes(lead.workTypes.map((w) => w.workType as ServiceCode)),
          suggestedWorkTypes: lead.workTypes.length > 0 ? [] : (data.suggested.get(lead.id) ?? []),
        })),
      })),
    };
    res.json(body);
  });

  return router;
}

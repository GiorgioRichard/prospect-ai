import { Router } from "express";
import { z } from "zod";
import {
  createSuppressionBodySchema,
  leadOptOutBodySchema,
  type LeadContactStatus,
  type Page,
  type Suppression,
} from "@prospect-ai/contracts";
import { withUserContext, type PrismaClient, type TenantTx } from "@prospect-ai/db";
import {
  canWrite,
  leadContactHashes,
  normalizeContact,
  suppressionHash,
  type SuppressionChannel,
  type SuppressionReason,
} from "@prospect-ai/domain";
import { getUserId } from "./auth.js";
import { HttpError } from "./http-error.js";
import { encodeCursor } from "./pagination.js";
import { requireActorRole } from "./tenant.js";
import { parseInput } from "./validation.js";

const workspaceParamsSchema = z.object({ workspaceId: z.uuid() });
const leadParamsSchema = z.object({ workspaceId: z.uuid(), leadId: z.uuid() });
const listQuerySchema = z.object({
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/** Canais suprimidos entre os contatos atuais do lead (verificação na leitura; ADR-009). */
export async function suppressedChannels(
  tx: TenantTx,
  workspaceId: string,
  key: string,
  lead: { email: string | null; phone: string | null },
): Promise<SuppressionChannel[]> {
  const hashes = leadContactHashes(key, lead);
  if (hashes.length === 0) return [];
  const hits = await tx.suppression.findMany({
    where: { organizationId: workspaceId, OR: hashes.map((h) => ({ channel: h.channel, contactHash: h.hash })) },
    select: { channel: true },
  });
  return [...new Set(hits.map((h) => h.channel as SuppressionChannel))];
}

/** Conjunto "canal:hash" das supressões do workspace, para checar muitos leads de uma vez. */
export async function suppressionSet(tx: TenantTx, workspaceId: string): Promise<Set<string>> {
  const rows = await tx.suppression.findMany({ where: { organizationId: workspaceId }, select: { channel: true, contactHash: true } });
  return new Set(rows.map((r) => `${r.channel}:${r.contactHash}`));
}

export function isSuppressed(set: Set<string>, key: string, lead: { email: string | null; phone: string | null }): boolean {
  return leadContactHashes(key, lead).some((h) => set.has(`${h.channel}:${h.hash}`));
}

/** Cancela follow-ups pendentes dos leads informados. */
export async function cancelFollowUps(tx: TenantTx, workspaceId: string, leadIds: string[], reason: string) {
  if (leadIds.length === 0) return 0;
  const res = await tx.followUp.updateMany({
    where: { organizationId: workspaceId, leadId: { in: leadIds }, status: "PENDING" },
    data: { status: "CANCELED", cancelReason: reason, closedAt: new Date() },
  });
  return res.count;
}

async function requireWriter(tx: TenantTx, workspaceId: string, userId: string) {
  const role = await requireActorRole(tx, workspaceId, userId);
  if (!canWrite(role)) throw new HttpError("FORBIDDEN", "Leitores não podem registrar opt-out");
}

const toSuppression = (row: { channel: string; reason: string; createdBy: string | null; createdAt: Date }): Suppression => ({
  channel: row.channel as SuppressionChannel,
  reason: row.reason as SuppressionReason,
  createdBy: row.createdBy,
  createdAt: row.createdAt.toISOString(),
});

export function createSuppressionRouter(prisma: PrismaClient, key: string): Router {
  const router = Router({ mergeParams: true });

  /** Lista sem o contato (só o hash existe no banco). Cursor = posição (lista só cresce). */
  router.get("/suppressions", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const query = parseInput(listQuerySchema, req.query);
    const offsetRaw = query.cursor ? Buffer.from(query.cursor, "base64url").toString("utf8") : "0";
    if (!/^\d{1,7}$/.test(offsetRaw)) throw new HttpError("INVALID_INPUT", "Cursor inválido");
    const offset = Number(offsetRaw);

    const rows = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      return tx.suppression.findMany({
        where: { organizationId: workspaceId },
        orderBy: [{ createdAt: "desc" }, { contactHash: "asc" }],
        skip: offset,
        take: query.limit + 1,
        select: { channel: true, reason: true, createdBy: true, createdAt: true },
      });
    });
    const body: Page<Suppression> = {
      items: rows.slice(0, query.limit).map(toSuppression),
      nextCursor: rows.length > query.limit ? encodeCursor(String(offset + query.limit)) : null,
    };
    res.json(body);
  });

  /** Opt-out de um contato avulso (vale também para leads que chegarem depois, de qualquer fonte). */
  router.post("/suppression", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const body = parseInput(createSuppressionBodySchema, req.body);
    const normalized = normalizeContact(body.channel, body.contact);
    if (!normalized) throw new HttpError("INVALID_INPUT", body.channel === "EMAIL" ? "E-mail inválido" : "Telefone inválido");
    const hash = suppressionHash(key, body.channel, normalized);

    const result = await withUserContext(prisma, userId, async (tx) => {
      await requireWriter(tx, workspaceId, userId);
      const pk = { organizationId_channel_contactHash: { organizationId: workspaceId, channel: body.channel, contactHash: hash } };
      const existing = await tx.suppression.findUnique({ where: pk });
      const row =
        existing ??
        (await tx.suppression.create({
          data: { organizationId: workspaceId, channel: body.channel, contactHash: hash, reason: body.reason, createdBy: userId },
        }));
      // Leads atuais com esse contato perdem os follow-ups pendentes.
      const leads = await tx.lead.findMany({
        where: { organizationId: workspaceId, ...(body.channel === "EMAIL" ? { email: { not: null } } : { phone: { not: null } }) },
        select: { id: true, email: true, phone: true },
      });
      const matching = leads.filter((l) => leadContactHashes(key, l).some((h) => h.channel === body.channel && h.hash === hash));
      await cancelFollowUps(
        tx,
        workspaceId,
        matching.map((l) => l.id),
        "SUPPRESSED",
      );
      return { created: !existing, row };
    });
    res.status(result.created ? 201 : 200).json({ created: result.created, suppression: toSuppression(result.row) });
  });

  /** Opt-out a partir do lead: suprime todos os contatos conhecidos dele e registra no histórico. */
  router.post("/leads/:leadId/opt-out", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, leadId } = parseInput(leadParamsSchema, req.params);
    const body = parseInput(leadOptOutBodySchema, req.body ?? {});

    const channels = await withUserContext(prisma, userId, async (tx) => {
      await requireWriter(tx, workspaceId, userId);
      const lead = await tx.lead.findFirst({ where: { id: leadId, organizationId: workspaceId }, select: { email: true, phone: true } });
      if (!lead) throw new HttpError("NOT_FOUND", "Lead não encontrado");
      const hashes = leadContactHashes(key, lead);
      if (hashes.length === 0) throw new HttpError("INVALID_INPUT", "Este lead não tem e-mail nem telefone para suprimir");
      await tx.suppression.createMany({
        data: hashes.map((h) => ({
          organizationId: workspaceId,
          channel: h.channel,
          contactHash: h.hash,
          reason: body.reason,
          createdBy: userId,
        })),
        skipDuplicates: true,
      });
      await cancelFollowUps(tx, workspaceId, [leadId], "SUPPRESSED");
      await tx.leadEvent.create({
        data: {
          organizationId: workspaceId,
          leadId,
          actorId: userId,
          type: "OPT_OUT",
          payload: { channels: hashes.map((h) => h.channel), reason: body.reason },
        },
      });
      return hashes.map((h) => h.channel);
    });
    const response: LeadContactStatus = { suppressed: true, channels };
    res.status(201).json(response);
  });

  router.get("/leads/:leadId/contact-status", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, leadId } = parseInput(leadParamsSchema, req.params);
    const channels = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      const lead = await tx.lead.findFirst({ where: { id: leadId, organizationId: workspaceId }, select: { email: true, phone: true } });
      if (!lead) throw new HttpError("NOT_FOUND", "Lead não encontrado");
      return suppressedChannels(tx, workspaceId, key, lead);
    });
    const body: LeadContactStatus = { suppressed: channels.length > 0, channels };
    res.json(body);
  });

  return router;
}

import { Router } from "express";
import { z } from "zod";
import {
  confirmMessageBodySchema,
  createFollowUpBodySchema,
  createMessageBodySchema,
  createTemplateBodySchema,
  followUpListQuerySchema,
  messageListQuerySchema,
  updateFollowUpBodySchema,
  updateTemplateBodySchema,
  type FollowUp,
  type Message,
  type Page,
  type Template,
} from "@prospect-ai/contracts";
import { isUniqueViolation, withUserContext, type PrismaClient, type TenantTx } from "@prospect-ai/db";
import {
  NICHES,
  TEMPLATE_FIELDS,
  attentionPoints,
  canManageMembers,
  canWrite,
  composeLink,
  normalizeBrazilianPhone,
  normalizeEmail,
  renderTemplate,
  unknownFields,
  type MessageChannel,
  type NicheCode,
  type SignalCode,
} from "@prospect-ai/domain";
import { getUserId } from "./auth.js";
import { HttpError } from "./http-error.js";
import { readIdempotencyKey } from "./jobs.js";
import { decodeCursor, toPage } from "./pagination.js";
import { suppressedChannels } from "./suppression.js";
import { requireActorRole } from "./tenant.js";
import { parseInput } from "./validation.js";

const workspaceParamsSchema = z.object({ workspaceId: z.uuid() });
const templateParamsSchema = z.object({ workspaceId: z.uuid(), templateId: z.uuid() });
const leadParamsSchema = z.object({ workspaceId: z.uuid(), leadId: z.uuid() });
const messageParamsSchema = z.object({ workspaceId: z.uuid(), messageId: z.uuid() });
const followUpParamsSchema = z.object({ workspaceId: z.uuid(), followUpId: z.uuid() });
const templateListQuerySchema = z.object({ archived: z.enum(["true", "false"]).default("false") });

const BLOCKED = "Contato bloqueado: este lead pediu para não ser contatado (opt-out)";

async function requireWriter(tx: TenantTx, workspaceId: string, userId: string) {
  const role = await requireActorRole(tx, workspaceId, userId);
  if (!canWrite(role)) throw new HttpError("FORBIDDEN", "Leitores não podem preparar mensagens nem follow-ups");
}

async function requireTemplateManager(tx: TenantTx, workspaceId: string, userId: string) {
  const role = await requireActorRole(tx, workspaceId, userId);
  if (!canManageMembers(role)) throw new HttpError("FORBIDDEN", "Só proprietários e administradores gerenciam templates");
}

function checkTemplateText(subject: string | undefined, body: string | undefined) {
  const unknown = unknownFields(`${subject ?? ""}\n${body ?? ""}`);
  if (unknown.length > 0) {
    throw new HttpError("INVALID_INPUT", `Campos desconhecidos: ${unknown.join(", ")}. Disponíveis: ${TEMPLATE_FIELDS.join(", ")}`);
  }
}

const TEMPLATE_INCLUDE = { versions: { orderBy: { version: "desc" as const }, take: 1 } };

function toTemplate(row: {
  id: string;
  name: string;
  channel: string;
  currentVersion: number;
  archivedAt: Date | null;
  updatedAt: Date;
  versions: { id: string; version: number; subject: string | null; body: string }[];
}): Template {
  const v = row.versions[0];
  if (!v) throw new HttpError("INTERNAL", "Template sem versão");
  return {
    id: row.id,
    name: row.name,
    channel: row.channel as MessageChannel,
    version: v.version,
    versionId: v.id,
    subject: v.subject,
    body: v.body,
    archived: row.archivedAt !== null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

const MESSAGE_INCLUDE = {
  lead: { select: { name: true } },
  templateVersion: { select: { version: true, template: { select: { name: true } } } },
} as const;

function toMessage(row: {
  id: string;
  leadId: string;
  channel: string;
  recipient: string;
  subject: string | null;
  body: string;
  status: string;
  createdAt: Date;
  sentAt: Date | null;
  lead: { name: string };
  templateVersion: { version: number; template: { name: string } };
}): Message {
  const channel = row.channel as MessageChannel;
  return {
    id: row.id,
    leadId: row.leadId,
    leadName: row.lead.name,
    channel,
    recipient: row.recipient,
    subject: row.subject,
    body: row.body,
    status: row.status as Message["status"],
    templateName: row.templateVersion.template.name,
    templateVersion: row.templateVersion.version,
    composeUrl: composeLink(channel, row.recipient, row.subject, row.body),
    createdAt: row.createdAt.toISOString(),
    sentAt: row.sentAt?.toISOString() ?? null,
  };
}

function toFollowUp(
  row: {
    id: string;
    leadId: string;
    messageId: string | null;
    dueAt: Date;
    status: string;
    note: string | null;
    cancelReason: string | null;
    createdAt: Date;
    lead: { name: string };
  },
  now: Date,
): FollowUp {
  return {
    id: row.id,
    leadId: row.leadId,
    leadName: row.lead.name,
    messageId: row.messageId,
    dueAt: row.dueAt.toISOString(),
    status: row.status as FollowUp["status"],
    note: row.note,
    cancelReason: row.cancelReason,
    overdue: row.status === "PENDING" && row.dueAt < now,
    createdAt: row.createdAt.toISOString(),
  };
}

export function createMessagesRouter(prisma: PrismaClient, key: string): Router {
  const router = Router({ mergeParams: true });

  // ------------------------------------------------------------ templates

  router.get("/message-templates", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const query = parseInput(templateListQuerySchema, req.query);
    const rows = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      return tx.messageTemplate.findMany({
        where: { organizationId: workspaceId, archivedAt: query.archived === "true" ? { not: null } : null },
        orderBy: [{ name: "asc" }],
        include: TEMPLATE_INCLUDE,
      });
    });
    res.json({ items: rows.map(toTemplate), fields: [...TEMPLATE_FIELDS] });
  });

  router.post("/message-templates", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const body = parseInput(createTemplateBodySchema, req.body);
    checkTemplateText(body.subject, body.body);
    const row = await withUserContext(prisma, userId, async (tx) => {
      await requireTemplateManager(tx, workspaceId, userId);
      const template = await tx.messageTemplate.create({
        data: { organizationId: workspaceId, name: body.name, channel: body.channel, createdBy: userId },
      });
      await tx.messageTemplateVersion.create({
        data: {
          organizationId: workspaceId,
          templateId: template.id,
          version: 1,
          subject: body.channel === "EMAIL" ? (body.subject ?? null) : null,
          body: body.body,
          createdBy: userId,
        },
      });
      return tx.messageTemplate.findUniqueOrThrow({ where: { id: template.id }, include: TEMPLATE_INCLUDE });
    }).catch((err: unknown) => {
      if (isUniqueViolation(err)) throw new HttpError("CONFLICT", "Já existe um template com esse nome");
      throw err;
    });
    res.status(201).json(toTemplate(row));
  });

  /** Mudar texto cria nova versão; nome e arquivamento mudam o template. */
  router.patch("/message-templates/:templateId", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, templateId } = parseInput(templateParamsSchema, req.params);
    const body = parseInput(updateTemplateBodySchema, req.body);
    checkTemplateText(body.subject, body.body);
    const row = await withUserContext(prisma, userId, async (tx) => {
      await requireTemplateManager(tx, workspaceId, userId);
      const current = await tx.messageTemplate.findFirst({ where: { id: templateId, organizationId: workspaceId }, include: TEMPLATE_INCLUDE });
      if (!current) throw new HttpError("NOT_FOUND", "Template não encontrado");
      if (current.currentVersion !== body.expectedVersion) {
        throw new HttpError("CONFLICT", "O template foi alterado por outra pessoa; recarregue");
      }
      const latest = current.versions[0];
      const newSubject = body.subject !== undefined ? body.subject || null : (latest?.subject ?? null);
      const newBody = body.body ?? latest?.body ?? "";
      const textChanged = newBody !== latest?.body || (current.channel === "EMAIL" && newSubject !== latest.subject);
      const version = textChanged ? current.currentVersion + 1 : current.currentVersion;
      if (textChanged) {
        await tx.messageTemplateVersion.create({
          data: {
            organizationId: workspaceId,
            templateId,
            version,
            subject: current.channel === "EMAIL" ? newSubject : null,
            body: newBody,
            createdBy: userId,
          },
        });
      }
      const updated = await tx.messageTemplate.updateMany({
        where: { id: templateId, organizationId: workspaceId, currentVersion: body.expectedVersion },
        data: {
          currentVersion: version,
          ...(body.name ? { name: body.name } : {}),
          ...(body.archived !== undefined ? { archivedAt: body.archived ? new Date() : null } : {}),
        },
      });
      if (updated.count === 0) throw new HttpError("CONFLICT", "O template foi alterado por outra pessoa; recarregue");
      return tx.messageTemplate.findUniqueOrThrow({ where: { id: templateId }, include: TEMPLATE_INCLUDE });
    }).catch((err: unknown) => {
      if (isUniqueViolation(err)) throw new HttpError("CONFLICT", "Já existe um template com esse nome ou versão");
      throw err;
    });
    res.json(toTemplate(row));
  });

  // ------------------------------------------------------------ mensagens

  /** Prepara o rascunho (texto renderizado e guardado). Nada é enviado pelo sistema. */
  router.post("/leads/:leadId/messages", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, leadId } = parseInput(leadParamsSchema, req.params);
    const body = parseInput(createMessageBodySchema, req.body);
    const now = new Date();

    const row = await withUserContext(prisma, userId, async (tx) => {
      await requireWriter(tx, workspaceId, userId);
      const lead = await tx.lead.findFirst({
        where: { id: leadId, organizationId: workspaceId },
        select: { name: true, niche: true, domain: true, website: true, email: true, phone: true, municipality: { select: { name: true } } },
      });
      if (!lead) throw new HttpError("NOT_FOUND", "Lead não encontrado");
      if ((await suppressedChannels(tx, workspaceId, key, lead)).length > 0) throw new HttpError("CONFLICT", BLOCKED);

      const version = await tx.messageTemplateVersion.findFirst({
        where: { organizationId: workspaceId, templateId: body.templateId, version: body.templateVersion },
        select: { id: true, subject: true, body: true, template: { select: { channel: true, archivedAt: true } } },
      });
      if (!version) throw new HttpError("NOT_FOUND", "Template ou versão não encontrado");
      if (version.template.archivedAt) throw new HttpError("INVALID_INPUT", "Template arquivado");
      const channel = version.template.channel as MessageChannel;
      const recipient = channel === "EMAIL" ? normalizeEmail(lead.email) : normalizeBrazilianPhone(lead.phone);
      if (!recipient) {
        throw new HttpError("INVALID_INPUT", channel === "EMAIL" ? "Este lead não tem e-mail válido" : "Este lead não tem telefone válido para WhatsApp");
      }

      const evidences = await tx.evidence.findMany({
        where: { organizationId: workspaceId, leadId, status: "HUMAN_VERIFIED", OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
        orderBy: [{ observedAt: "desc" }],
        select: { signalCode: true, observedValue: true },
      });
      const values = {
        empresa: lead.name,
        cidade: lead.municipality?.name ?? "",
        nicho: lead.niche ? NICHES[lead.niche as NicheCode].label.toLowerCase() : "",
        site: lead.domain ?? lead.website ?? "",
        pontos_de_atencao: attentionPoints(evidences.map((e) => ({ ...e, signalCode: e.signalCode as SignalCode }))),
      };
      const renderedBody = renderTemplate(version.body, values);
      const renderedSubject = version.subject ? renderTemplate(version.subject, values) : null;
      const missing = [
        ...(renderedBody.ok ? [] : renderedBody.missing),
        ...(renderedSubject && !renderedSubject.ok ? renderedSubject.missing : []),
      ];
      if (!renderedBody.ok || (renderedSubject && !renderedSubject.ok)) {
        throw new HttpError(
          "INVALID_INPUT",
          `Faltam dados do lead para este template: ${[...new Set(missing)].join(", ")}. Use [[ ]] para trechos opcionais.`,
          { missing: [...new Set(missing)] },
        );
      }
      return tx.message.create({
        data: {
          organizationId: workspaceId,
          leadId,
          templateVersionId: version.id,
          channel,
          recipient,
          subject: renderedSubject?.ok ? renderedSubject.text : null,
          body: renderedBody.text,
          createdBy: userId,
        },
        include: MESSAGE_INCLUDE,
      });
    });
    res.status(201).json(toMessage(row));
  });

  router.get("/messages", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const query = parseInput(messageListQuerySchema, req.query);
    const after = decodeCursor(query.cursor);
    const rows = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      return tx.message.findMany({
        where: {
          organizationId: workspaceId,
          ...(query.status ? { status: query.status } : {}),
          ...(query.leadId ? { leadId: query.leadId } : {}),
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: query.limit + 1,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
        include: MESSAGE_INCLUDE,
      });
    });
    const page = toPage(rows, query.limit, (r) => r.id);
    const body: Page<Message> = { items: page.items.map(toMessage), nextCursor: page.nextCursor };
    res.json(body);
  });

  /**
   * Confirma que a pessoa enviou a mensagem (API.md: Idempotency-Key obrigatório). Registra no
   * histórico, move de Novo para Contatado e cria o follow-up sugerido, tudo na mesma transação.
   */
  router.post("/messages/:messageId/confirm", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, messageId } = parseInput(messageParamsSchema, req.params);
    const confirmKey = readIdempotencyKey(req);
    const body = parseInput(confirmMessageBodySchema, req.body);
    const now = new Date();
    const sentAt = body.sentAt ? new Date(body.sentAt) : now;
    if (sentAt.getTime() > now.getTime() + 60_000) throw new HttpError("INVALID_INPUT", "A data de envio não pode estar no futuro");
    const followUpAt = body.followUpAt ? new Date(body.followUpAt) : null;
    if (followUpAt && followUpAt <= now) throw new HttpError("INVALID_INPUT", "O follow-up precisa ser no futuro");

    const row = await withUserContext(prisma, userId, async (tx) => {
      await requireWriter(tx, workspaceId, userId);
      const message = await tx.message.findFirst({
        where: { id: messageId, organizationId: workspaceId },
        include: { ...MESSAGE_INCLUDE, lead: { select: { name: true, email: true, phone: true, stage: true, version: true } } },
      });
      if (!message) throw new HttpError("NOT_FOUND", "Mensagem não encontrada");
      if (message.status === "SENT") {
        if (message.confirmKey === confirmKey) return message; // repetição da mesma confirmação
        throw new HttpError("CONFLICT", "Esta mensagem já foi confirmada como enviada");
      }
      if (message.status !== "DRAFT") throw new HttpError("CONFLICT", "Mensagem descartada não pode ser confirmada");
      if (body.channel !== message.channel) throw new HttpError("INVALID_INPUT", "Canal diferente do preparado");
      if ((await suppressedChannels(tx, workspaceId, key, message.lead)).length > 0) throw new HttpError("CONFLICT", BLOCKED);

      const updated = await tx.message.updateMany({
        where: { id: messageId, organizationId: workspaceId, status: "DRAFT" },
        data: { status: "SENT", sentAt, confirmedBy: userId, confirmedAt: now, confirmKey },
      });
      if (updated.count === 0) throw new HttpError("CONFLICT", "A mensagem mudou; recarregue");
      await tx.leadEvent.create({
        data: {
          organizationId: workspaceId,
          leadId: message.leadId,
          actorId: userId,
          type: "MESSAGE_SENT",
          payload: { messageId, channel: message.channel, sentAt: sentAt.toISOString() },
        },
      });
      if (message.lead.stage === "NEW") {
        const moved = await tx.lead.updateMany({
          where: { id: message.leadId, organizationId: workspaceId, stage: "NEW", version: message.lead.version },
          data: { stage: "CONTACTED", version: { increment: 1 } },
        });
        if (moved.count === 1) {
          await tx.leadEvent.create({
            data: {
              organizationId: workspaceId,
              leadId: message.leadId,
              actorId: userId,
              type: "STAGE_CHANGED",
              payload: { from: "NEW", to: "CONTACTED", lostReason: null, note: "Mensagem enviada" },
            },
          });
        }
      }
      if (followUpAt) {
        await tx.followUp.create({
          data: { organizationId: workspaceId, leadId: message.leadId, messageId, dueAt: followUpAt, createdBy: userId },
        });
      }
      return tx.message.findUniqueOrThrow({ where: { id: messageId }, include: MESSAGE_INCLUDE });
    }).catch((err: unknown) => {
      if (isUniqueViolation(err)) throw new HttpError("CONFLICT", "Idempotency-Key já usada em outra confirmação");
      throw err;
    });
    res.json(toMessage(row));
  });

  router.post("/messages/:messageId/discard", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, messageId } = parseInput(messageParamsSchema, req.params);
    const row = await withUserContext(prisma, userId, async (tx) => {
      await requireWriter(tx, workspaceId, userId);
      const updated = await tx.message.updateMany({
        where: { id: messageId, organizationId: workspaceId, status: "DRAFT" },
        data: { status: "DISCARDED" },
      });
      const message = await tx.message.findFirst({ where: { id: messageId, organizationId: workspaceId }, include: MESSAGE_INCLUDE });
      if (!message) throw new HttpError("NOT_FOUND", "Mensagem não encontrada");
      if (updated.count === 0 && message.status !== "DISCARDED") throw new HttpError("CONFLICT", "Só rascunhos podem ser descartados");
      return message;
    });
    res.json(toMessage(row));
  });

  // ------------------------------------------------------------ follow-ups

  router.get("/follow-ups", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const query = parseInput(followUpListQuerySchema, req.query);
    const rows = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      return tx.followUp.findMany({
        where: { organizationId: workspaceId, status: query.status, ...(query.leadId ? { leadId: query.leadId } : {}) },
        orderBy: query.status === "PENDING" ? [{ dueAt: "asc" }, { id: "asc" }] : [{ closedAt: "desc" }, { id: "desc" }],
        take: query.limit,
        include: { lead: { select: { name: true } } },
      });
    });
    const now = new Date();
    res.json({ items: rows.map((r) => toFollowUp(r, now)) });
  });

  router.post("/leads/:leadId/follow-ups", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, leadId } = parseInput(leadParamsSchema, req.params);
    const body = parseInput(createFollowUpBodySchema, req.body);
    const dueAt = new Date(body.dueAt);
    if (dueAt <= new Date()) throw new HttpError("INVALID_INPUT", "O follow-up precisa ser no futuro");
    const row = await withUserContext(prisma, userId, async (tx) => {
      await requireWriter(tx, workspaceId, userId);
      const lead = await tx.lead.findFirst({ where: { id: leadId, organizationId: workspaceId }, select: { email: true, phone: true } });
      if (!lead) throw new HttpError("NOT_FOUND", "Lead não encontrado");
      if ((await suppressedChannels(tx, workspaceId, key, lead)).length > 0) throw new HttpError("CONFLICT", BLOCKED);
      return tx.followUp.create({
        data: { organizationId: workspaceId, leadId, dueAt, note: body.note || null, createdBy: userId },
        include: { lead: { select: { name: true } } },
      });
    });
    res.status(201).json(toFollowUp(row, new Date()));
  });

  router.patch("/follow-ups/:followUpId", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, followUpId } = parseInput(followUpParamsSchema, req.params);
    const body = parseInput(updateFollowUpBodySchema, req.body);
    const row = await withUserContext(prisma, userId, async (tx) => {
      await requireWriter(tx, workspaceId, userId);
      const updated = await tx.followUp.updateMany({
        where: { id: followUpId, organizationId: workspaceId, status: "PENDING" },
        data: { status: body.status, closedAt: new Date(), ...(body.status === "CANCELED" ? { cancelReason: "MANUAL" } : {}) },
      });
      const followUp = await tx.followUp.findFirst({
        where: { id: followUpId, organizationId: workspaceId },
        include: { lead: { select: { name: true } } },
      });
      if (!followUp) throw new HttpError("NOT_FOUND", "Follow-up não encontrado");
      if (updated.count === 0) throw new HttpError("CONFLICT", "Este follow-up já foi concluído ou cancelado");
      return followUp;
    });
    res.json(toFollowUp(row, new Date()));
  });

  return router;
}

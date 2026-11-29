import {
  FOLLOW_UP_STATUSES,
  MESSAGE_CHANNELS,
  SUPPRESSION_CHANNELS,
  SUPPRESSION_REASONS,
  TEMPLATE_FIELDS,
  TEMPLATE_LIMITS,
} from "@prospect-ai/domain";
import { z } from "zod";

export const messageChannelSchema = z.enum(MESSAGE_CHANNELS);
export const suppressionChannelSchema = z.enum(SUPPRESSION_CHANNELS);
export const suppressionReasonSchema = z.enum(SUPPRESSION_REASONS);
export const followUpStatusSchema = z.enum(FOLLOW_UP_STATUSES);

// ---------------------------------------------------------------- supressão

export const createSuppressionBodySchema = z.strictObject({
  channel: suppressionChannelSchema,
  contact: z.string().trim().min(3).max(254),
  reason: suppressionReasonSchema.default("OPT_OUT_REQUEST"),
});
export type CreateSuppressionBody = z.infer<typeof createSuppressionBodySchema>;

/** Supressão listada sem o contato (só o hash existe no banco; ADR-009). */
export const suppressionSchema = z.object({
  channel: suppressionChannelSchema,
  reason: suppressionReasonSchema,
  createdBy: z.uuid().nullable(),
  createdAt: z.iso.datetime(),
});
export type Suppression = z.infer<typeof suppressionSchema>;

export const createSuppressionResultSchema = z.object({ created: z.boolean(), suppression: suppressionSchema });

export const leadOptOutBodySchema = z.strictObject({ reason: suppressionReasonSchema.default("OPT_OUT_REQUEST") });

export const leadContactStatusSchema = z.object({
  suppressed: z.boolean(),
  channels: z.array(suppressionChannelSchema),
});
export type LeadContactStatus = z.infer<typeof leadContactStatusSchema>;

// ---------------------------------------------------------------- templates

const templateText = {
  subject: z.string().trim().max(TEMPLATE_LIMITS.subject).optional(),
  body: z.string().trim().min(1).max(TEMPLATE_LIMITS.body),
};

export const createTemplateBodySchema = z.strictObject({
  name: z.string().trim().min(1).max(TEMPLATE_LIMITS.name),
  channel: messageChannelSchema,
  ...templateText,
});
export type CreateTemplateBody = z.infer<typeof createTemplateBodySchema>;

/** Editar cria uma nova versão (as anteriores continuam valendo para mensagens já preparadas). */
export const updateTemplateBodySchema = z.strictObject({
  expectedVersion: z.number().int().min(1),
  name: z.string().trim().min(1).max(TEMPLATE_LIMITS.name).optional(),
  archived: z.boolean().optional(),
  ...templateText,
  body: templateText.body.optional(),
});
export type UpdateTemplateBody = z.infer<typeof updateTemplateBodySchema>;

export const templateSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  channel: messageChannelSchema,
  version: z.number().int().min(1),
  versionId: z.uuid(),
  subject: z.string().nullable(),
  body: z.string(),
  archived: z.boolean(),
  updatedAt: z.iso.datetime(),
});
export type Template = z.infer<typeof templateSchema>;

export const templateListSchema = z.object({ items: z.array(templateSchema), fields: z.array(z.enum(TEMPLATE_FIELDS)) });

// ---------------------------------------------------------------- mensagens

export const createMessageBodySchema = z.strictObject({
  templateId: z.uuid(),
  /** Versão que a pessoa escolheu (API.md: templateVersion). */
  templateVersion: z.number().int().min(1),
});
export type CreateMessageBody = z.infer<typeof createMessageBodySchema>;

export const confirmMessageBodySchema = z.strictObject({
  /** Quando a pessoa enviou de fato (padrão: agora); não pode estar no futuro. */
  sentAt: z.iso.datetime().optional(),
  channel: messageChannelSchema,
  /** Follow-up sugerido; omitir ou null dispensa. */
  followUpAt: z.iso.datetime().nullable().optional(),
});
export type ConfirmMessageBody = z.infer<typeof confirmMessageBodySchema>;

export const messageSchema = z.object({
  id: z.uuid(),
  leadId: z.uuid(),
  leadName: z.string(),
  channel: messageChannelSchema,
  recipient: z.string(),
  subject: z.string().nullable(),
  body: z.string(),
  status: z.enum(["DRAFT", "SENT", "DISCARDED"]),
  templateName: z.string(),
  templateVersion: z.number().int(),
  /** Abre o app de e-mail/WhatsApp da pessoa; nada é enviado pelo sistema. */
  composeUrl: z.string(),
  createdAt: z.iso.datetime(),
  sentAt: z.iso.datetime().nullable(),
});
export type Message = z.infer<typeof messageSchema>;

export const messageListQuerySchema = z.object({
  status: z.enum(["DRAFT", "SENT", "DISCARDED"]).optional(),
  leadId: z.uuid().optional(),
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

// ---------------------------------------------------------------- follow-ups

export const createFollowUpBodySchema = z.strictObject({
  dueAt: z.iso.datetime(),
  note: z.string().trim().max(500).optional(),
});

export const updateFollowUpBodySchema = z.strictObject({ status: z.enum(["DONE", "CANCELED"]) });

export const followUpSchema = z.object({
  id: z.uuid(),
  leadId: z.uuid(),
  leadName: z.string(),
  messageId: z.uuid().nullable(),
  dueAt: z.iso.datetime(),
  status: followUpStatusSchema,
  note: z.string().nullable(),
  cancelReason: z.string().nullable(),
  overdue: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type FollowUp = z.infer<typeof followUpSchema>;

export const followUpListQuerySchema = z.object({
  status: followUpStatusSchema.default("PENDING"),
  leadId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

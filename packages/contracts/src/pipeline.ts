import { LOST_REASONS, PIPELINE_NOTE_MAX_LENGTH, PIPELINE_STAGES } from "@prospect-ai/domain";
import { z } from "zod";
import { municipalitySchema, nicheCodeSchema } from "./profiles.js";

export const pipelineStageSchema = z.enum(PIPELINE_STAGES);
export const lostReasonSchema = z.enum(LOST_REASONS);

/** PATCH /leads/:id/stage. `expectedVersion` evita sobrescrever mudança de outra pessoa (409). */
export const changeStageBodySchema = z
  .strictObject({
    stage: pipelineStageSchema,
    expectedVersion: z.number().int().min(0),
    lostReason: lostReasonSchema.optional(),
    note: z.string().trim().max(PIPELINE_NOTE_MAX_LENGTH).optional(),
  })
  .refine((b) => b.stage !== "LOST" || b.lostReason !== undefined, { message: "Informe o motivo da perda", path: ["lostReason"] })
  .refine((b) => b.stage === "LOST" || b.lostReason === undefined, { message: "Motivo só vale para Perdido", path: ["lostReason"] })
  .refine((b) => b.lostReason !== "OTHER" || (b.note ?? "").length > 0, { message: "Descreva o motivo", path: ["note"] });
export type ChangeStageBody = z.infer<typeof changeStageBodySchema>;

export const addNoteBodySchema = z.strictObject({ text: z.string().trim().min(1).max(PIPELINE_NOTE_MAX_LENGTH) });
export type AddNoteBody = z.infer<typeof addNoteBodySchema>;

/** Marca de evento restaurado de backup: o autor do registro é quem restaurou (RLS). */
const restoredMarkerSchema = z.object({ originalActorId: z.uuid().nullable(), jobId: z.uuid() });

const eventBase = { id: z.uuid(), actorId: z.uuid().nullable(), createdAt: z.iso.datetime() };

export const leadEventSchema = z.discriminatedUnion("type", [
  z.object({
    ...eventBase,
    type: z.literal("STAGE_CHANGED"),
    payload: z.object({
      from: pipelineStageSchema,
      to: pipelineStageSchema,
      lostReason: lostReasonSchema.nullable(),
      note: z.string().nullable(),
      /** Presente quando o evento veio de um backup (E17): autor original, se conhecido. */
      restored: restoredMarkerSchema.optional(),
    }),
  }),
  z.object({
    ...eventBase,
    type: z.literal("NOTE"),
    payload: z.object({ text: z.string(), restored: restoredMarkerSchema.optional() }),
  }),
  z.object({
    ...eventBase,
    type: z.literal("BACKUP_RESTORED"),
    payload: z.object({
      sourceWorkspaceName: z.string(),
      exportedAt: z.iso.datetime(),
      outcome: z.enum(["CREATED", "UPDATED"]),
      jobId: z.uuid(),
    }),
  }),
  z.object({
    ...eventBase,
    type: z.literal("MESSAGE_SENT"),
    payload: z.object({ messageId: z.uuid(), channel: z.enum(["EMAIL", "WHATSAPP"]), sentAt: z.iso.datetime() }),
  }),
  z.object({
    ...eventBase,
    type: z.literal("OPT_OUT"),
    payload: z.object({ channels: z.array(z.enum(["EMAIL", "PHONE"])), reason: z.string() }),
  }),
  z.object({
    ...eventBase,
    type: z.literal("LEAD_MERGED"),
    payload: z.object({ mergedLeadId: z.uuid(), mergedName: z.string(), reason: z.string() }),
  }),
]);
export type LeadEvent = z.infer<typeof leadEventSchema>;

export const leadEventListQuerySchema = z.object({
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const pipelineCardSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  stage: pipelineStageSchema,
  version: z.number().int().min(0),
  niche: nicheCodeSchema.nullable(),
  municipality: municipalitySchema.nullable(),
  /** Data da última mudança de etapa (ou da criação, se nunca mudou). */
  stageSince: z.iso.datetime(),
});
export type PipelineCard = z.infer<typeof pipelineCardSchema>;

export const PIPELINE_COLUMN_LIMIT = 25;

export const pipelineSchema = z.object({
  columns: z.array(z.object({ stage: pipelineStageSchema, count: z.number().int().min(0), items: z.array(pipelineCardSchema) })),
});
export type Pipeline = z.infer<typeof pipelineSchema>;

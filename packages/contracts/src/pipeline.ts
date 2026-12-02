import { LOST_REASONS, PIPELINE_NOTE_MAX_LENGTH, PIPELINE_STAGES } from "@prospect-ai/domain";
import { z } from "zod";
import { municipalitySchema, nicheCodeSchema } from "./profiles.js";
import { workTypeSchema } from "./work-types.js";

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
    }),
  }),
  z.object({ ...eventBase, type: z.literal("NOTE"), payload: z.object({ text: z.string() }) }),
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
  z.object({
    ...eventBase,
    type: z.literal("WORK_TYPES_CHANGED"),
    payload: z.object({ from: z.array(workTypeSchema), to: z.array(workTypeSchema), acceptedSuggestion: z.boolean() }),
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
  /** Tipos de trabalho marcados (E18). */
  workTypes: z.array(workTypeSchema),
  /** Sugestão do sistema quando ainda não há tipo marcado. */
  suggestedWorkTypes: z.array(workTypeSchema),
});
export type PipelineCard = z.infer<typeof pipelineCardSchema>;

export const PIPELINE_COLUMN_LIMIT = 25;

export const pipelineSchema = z.object({
  columns: z.array(z.object({ stage: pipelineStageSchema, count: z.number().int().min(0), items: z.array(pipelineCardSchema) })),
});
export type Pipeline = z.infer<typeof pipelineSchema>;

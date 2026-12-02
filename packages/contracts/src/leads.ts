import { EVIDENCE_STATUSES, SIGNAL_CODES } from "@prospect-ai/domain";
import { z } from "zod";
import { pipelineStageSchema } from "./pipeline.js";
import { municipalityIdSchema, municipalitySchema, nicheCodeSchema } from "./profiles.js";
import { leadWorkTypeSchema, workTypeSchema } from "./work-types.js";

export const leadSourceSchema = z.object({
  provider: z.string(),
  externalId: z.string(),
  license: z.string().nullable(),
  observedAt: z.iso.datetime(),
});
export type LeadSource = z.infer<typeof leadSourceSchema>;

export const leadSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  stage: pipelineStageSchema,
  /** Versão para concorrência otimista (PATCH /leads/:id/stage). */
  version: z.number().int().min(0),
  niche: nicheCodeSchema.nullable(),
  municipality: municipalitySchema.nullable(),
  website: z.string().nullable(),
  domain: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  street: z.string().nullable(),
  houseNumber: z.string().nullable(),
  district: z.string().nullable(),
  postcode: z.string().nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  sources: z.array(leadSourceSchema),
  /** Tipos de trabalho marcados (E18), na ordem do catálogo. */
  workTypes: z.array(leadWorkTypeSchema),
  /** Sugestão do sistema; vazia quando já há tipos marcados ou não há base para sugerir. */
  suggestedWorkTypes: z.array(workTypeSchema),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Lead = z.infer<typeof leadSchema>;

export const leadListQuerySchema = z.object({
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  stage: pipelineStageSchema.optional(),
  municipalityId: z.coerce.number().pipe(municipalityIdSchema).optional(),
  niche: nicheCodeSchema.optional(),
  /** Só tipos marcados (sugestões não entram no filtro). */
  workType: workTypeSchema.optional(),
  q: z.string().trim().min(2).max(100).optional(),
});
export type LeadListQuery = z.infer<typeof leadListQuerySchema>;

export const createLeadBodySchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  niche: nicheCodeSchema.optional(),
  municipalityId: municipalityIdSchema.optional(),
  website: z.string().trim().max(2048).optional(),
  phone: z.string().trim().max(40).optional(),
  email: z.string().trim().max(254).optional(),
});
export type CreateLeadBody = z.infer<typeof createLeadBodySchema>;

export const duplicateCandidateSchema = z.object({
  id: z.uuid(),
  reason: z.string(),
  createdAt: z.iso.datetime(),
  /** Lead mais recente (será removido ao juntar). */
  lead: leadSchema,
  /** Lead mais antigo (é mantido ao juntar). */
  existingLead: leadSchema,
});
export type DuplicateCandidate = z.infer<typeof duplicateCandidateSchema>;

export const evidenceSchema = z.object({
  id: z.uuid(),
  signalCode: z.enum(SIGNAL_CODES),
  sourceUrl: z.string().nullable(),
  observedValue: z.unknown(),
  status: z.enum(EVIDENCE_STATUSES),
  methodologyVersion: z.string(),
  observedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime().nullable(),
  jobId: z.uuid().nullable(),
  verifiedAt: z.iso.datetime().nullable(),
});
export type Evidence = z.infer<typeof evidenceSchema>;

/** Lead com as evidências mais recentes de cada sinal. */
export const leadDetailSchema = leadSchema.extend({
  evidences: z.array(evidenceSchema),
  lastAuditAt: z.iso.datetime().nullable(),
});
export type LeadDetail = z.infer<typeof leadDetailSchema>;

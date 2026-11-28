import { INTENT_LEVELS, SUGGESTED_ACTIONS } from "@prospect-ai/domain";
import { z } from "zod";
import { jobStatusSchema } from "./jobs.js";
import { municipalitySchema, nicheCodeSchema, serviceCodeSchema } from "./profiles.js";

export const scoreClassSchema = z.enum(["A", "B", "C"]);
export const confidenceSchema = z.enum(["HIGH", "MEDIUM", "LOW"]);
export const suggestedActionSchema = z.enum(SUGGESTED_ACTIONS);

/** Fatores 0–1; null = desconhecido (não pontua e reduz a confiança). */
export const scoreFactorsSchema = z.object({
  technicalNeed: z.number().min(0).max(1).nullable(),
  serviceFit: z.number().min(0).max(1).nullable(),
  commercialSignals: z.number().min(0).max(1).nullable(),
  commercialCapacity: z.number().min(0).max(1).nullable(),
  dataQuality: z.number().min(0).max(1).nullable(),
});

export const serviceScoreSchema = z.object({
  service: serviceCodeSchema,
  points: z.number().int().min(0).max(100),
  scoreClass: scoreClassSchema,
  coverage: z.number().min(0).max(1),
  confidence: confidenceSchema,
  factors: scoreFactorsSchema,
  evidenceIds: z.array(z.uuid()),
  latestEvidenceAt: z.iso.datetime().nullable(),
  action: suggestedActionSchema,
  methodologyVersion: z.string(),
});
export type ServiceScoreView = z.infer<typeof serviceScoreSchema>;

/** POST /radar-runs: gera (ou devolve) o radar da semana atual de um perfil. */
export const createRadarRunBodySchema = z.strictObject({ profileId: z.uuid() });
export type CreateRadarRunBody = z.infer<typeof createRadarRunBodySchema>;

export const radarRunSchema = z.object({
  id: z.uuid(),
  profileId: z.uuid(),
  profileName: z.string(),
  weekStart: z.iso.date(),
  trigger: z.enum(["MANUAL", "SCHEDULED"]),
  status: jobStatusSchema,
  jobId: z.uuid(),
  methodologyVersion: z.string(),
  candidates: z.number().int().min(0),
  itemCount: z.number().int().min(0),
  createdAt: z.iso.datetime(),
  completedAt: z.iso.datetime().nullable(),
});
export type RadarRun = z.infer<typeof radarRunSchema>;

export const radarRunListQuerySchema = z.object({
  profileId: z.uuid().optional(),
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const radarItemSchema = serviceScoreSchema.extend({
  id: z.uuid(),
  rank: z.number().int().min(1),
  lead: z.object({
    id: z.uuid(),
    name: z.string(),
    niche: nicheCodeSchema.nullable(),
    municipality: municipalitySchema.nullable(),
    website: z.string().nullable(),
  }),
  /** Score de todos os serviços do perfil para o lead (melhor primeiro). */
  services: z.array(serviceScoreSchema),
  /** Intenção pela etapa atual do pipeline (interesse real só após interação registrada). */
  intent: z.enum(INTENT_LEVELS),
  /** Contato suprimido (opt-out) depois do snapshot: não preparar contato. */
  contactBlocked: z.boolean(),
  feedback: z.object({
    relevant: z.number().int().min(0),
    notRelevant: z.number().int().min(0),
    mine: z.object({ relevant: z.boolean(), note: z.string().nullable() }).nullable(),
  }),
});
export type RadarItem = z.infer<typeof radarItemSchema>;

export const radarItemListQuerySchema = z.object({
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  scoreClass: scoreClassSchema.optional(),
  confidence: confidenceSchema.optional(),
  service: serviceCodeSchema.optional(),
  municipalityId: z.coerce.number().int().optional(),
});
export type RadarItemListQuery = z.infer<typeof radarItemListQuerySchema>;

export const radarFeedbackBodySchema = z.strictObject({
  relevant: z.boolean(),
  note: z.string().trim().max(500).optional(),
});
export type RadarFeedbackBody = z.infer<typeof radarFeedbackBodySchema>;

/** GET /leads/:id/scores: score atual (recalculado na leitura) por perfil e serviço. */
export const leadScoresSchema = z.object({
  methodologyVersion: z.string(),
  calculatedAt: z.iso.datetime(),
  profiles: z.array(
    z.object({
      profileId: z.uuid(),
      profileName: z.string(),
      scores: z.array(serviceScoreSchema),
    }),
  ),
});
export type LeadScores = z.infer<typeof leadScoresSchema>;

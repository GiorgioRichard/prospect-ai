import { EVIDENCE_STATUSES, REVIEW_DECISIONS, REVIEW_NOTE_MAX_LENGTH, REVIEW_REASONS, SIGNAL_CODES } from "@prospect-ai/domain";
import { z } from "zod";
import { evidenceSchema } from "./leads.js";

/** POST /evidences/:id/reviews. `expectedStatus` é o estado que a pessoa via (409 se mudou). */
export const reviewEvidenceBodySchema = z
  .strictObject({
    decision: z.enum(REVIEW_DECISIONS),
    note: z.string().trim().max(REVIEW_NOTE_MAX_LENGTH).optional(),
    expectedStatus: z.enum(EVIDENCE_STATUSES),
  })
  .refine((b) => b.decision !== "REJECT" || (b.note ?? "").length > 0, {
    message: "Explique o motivo da rejeição",
    path: ["note"],
  });
export type ReviewEvidenceBody = z.infer<typeof reviewEvidenceBodySchema>;

export const evidenceReviewSchema = z.object({
  id: z.uuid(),
  reason: z.enum(REVIEW_REASONS),
  decision: z.enum(REVIEW_DECISIONS).nullable(),
  fromStatus: z.enum(EVIDENCE_STATUSES),
  toStatus: z.enum(EVIDENCE_STATUSES),
  note: z.string().nullable(),
  reviewerId: z.uuid().nullable(),
  createdAt: z.iso.datetime(),
});
export type EvidenceReview = z.infer<typeof evidenceReviewSchema>;

/** Evidência com o histórico de revisões (mais antigas primeiro). */
export const evidenceWithReviewsSchema = evidenceSchema.extend({ reviews: z.array(evidenceReviewSchema) });
export type EvidenceWithReviews = z.infer<typeof evidenceWithReviewsSchema>;

/** Item da fila de revisão: a evidência e o lead a que pertence. */
export const reviewQueueItemSchema = evidenceSchema.extend({
  lead: z.object({ id: z.uuid(), name: z.string(), website: z.string().nullable() }),
});
export type ReviewQueueItem = z.infer<typeof reviewQueueItemSchema>;

export const reviewQueueQuerySchema = z.object({
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  signalCode: z.enum(SIGNAL_CODES).optional(),
});
export type ReviewQueueQuery = z.infer<typeof reviewQueueQuerySchema>;

export const evidenceSummarySchema = z.object({
  /** Evidências mais recentes de cada sinal, vigentes, aguardando decisão humana. */
  pending: z.number().int(),
  /** Das pendentes, as que contradizem uma evidência verificada. */
  conflicts: z.number().int(),
  /** Última decisão humana por evidência. */
  approved: z.number().int(),
  rejected: z.number().int(),
  /** approved / (approved + rejected); null sem revisões. */
  precision: z.number().min(0).max(1).nullable(),
  /** Meta do PRD: >= 90% em 100 verificações humanas. */
  target: z.object({ precision: z.number(), sample: z.number().int() }),
});
export type EvidenceSummary = z.infer<typeof evidenceSummarySchema>;

export const leadEvidenceHistorySchema = z.object({ items: z.array(evidenceWithReviewsSchema) });
export type LeadEvidenceHistory = z.infer<typeof leadEvidenceHistorySchema>;

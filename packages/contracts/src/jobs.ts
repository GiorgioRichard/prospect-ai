import { z } from "zod";
import { uniqueArray } from "./arrays.js";
import { municipalityIdSchema, nicheCodeSchema } from "./profiles.js";

export const JOB_LIMITS = { defaultResults: 200, maxResults: 1000 } as const;

export const jobStatusSchema = z.enum(["QUEUED", "RUNNING", "SUCCEEDED", "PARTIAL", "FAILED", "CANCELED"]);
export type JobStatus = z.infer<typeof jobStatusSchema>;
export const ACTIVE_JOB_STATUSES: readonly JobStatus[] = ["QUEUED", "RUNNING"];

export const jobTypeSchema = z.enum(["OSM_SEARCH"]);
export type JobType = z.infer<typeof jobTypeSchema>;

/** Header Idempotency-Key (docs/API.md): obrigatório na criação de jobs. */
export const idempotencyKeySchema = z
  .string()
  .min(8)
  .max(100)
  .regex(/^[A-Za-z0-9_-]+$/);

export const createSearchJobBodySchema = z.strictObject({
  municipalityIds: uniqueArray(municipalityIdSchema, "cidades"),
  niches: uniqueArray(nicheCodeSchema, "nichos"),
  limit: z.number().int().min(1).max(JOB_LIMITS.maxResults).default(JOB_LIMITS.defaultResults),
});
export type CreateSearchJobBody = z.infer<typeof createSearchJobBodySchema>;

/** Cobertura de campos por cidade e nicho (gate G2 do roadmap). */
export const jobCoverageItemSchema = z.object({
  municipalityId: municipalityIdSchema,
  niche: nicheCodeSchema,
  found: z.number().int().min(0),
  withWebsite: z.number().int().min(0),
  withPhone: z.number().int().min(0),
  withAddress: z.number().int().min(0),
});
export type JobCoverageItem = z.infer<typeof jobCoverageItemSchema>;

export const jobResultSchema = z.object({
  created: z.number().int().min(0),
  updated: z.number().int().min(0),
  merged: z.number().int().min(0),
  duplicateCandidates: z.number().int().min(0),
  skipped: z.number().int().min(0),
  coverage: z.array(jobCoverageItemSchema),
});
export type JobResult = z.infer<typeof jobResultSchema>;

export const jobErrorSchema = z.object({ scope: z.string(), message: z.string() });
export type JobError = z.infer<typeof jobErrorSchema>;

export const jobSchema = z.object({
  id: z.uuid(),
  type: jobTypeSchema,
  status: jobStatusSchema,
  payload: createSearchJobBodySchema,
  progress: z.object({ total: z.number().int().min(0), processed: z.number().int().min(0) }),
  result: jobResultSchema.nullable(),
  errors: z.array(jobErrorSchema),
  attempts: z.number().int().min(0),
  cancelRequested: z.boolean(),
  createdAt: z.iso.datetime(),
  startedAt: z.iso.datetime().nullable(),
  finishedAt: z.iso.datetime().nullable(),
});
export type Job = z.infer<typeof jobSchema>;

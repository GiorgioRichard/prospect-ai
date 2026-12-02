import { z } from "zod";
import { uniqueArray } from "./arrays.js";
import { backupRestorePayloadSchema, backupRestoreResultSchema } from "./backup-job.js";
import { municipalityIdSchema, nicheCodeSchema } from "./profiles.js";

export const JOB_LIMITS = { defaultResults: 200, maxResults: 1000 } as const;

export const jobStatusSchema = z.enum(["QUEUED", "RUNNING", "SUCCEEDED", "PARTIAL", "FAILED", "CANCELED"]);
export type JobStatus = z.infer<typeof jobStatusSchema>;
export const ACTIVE_JOB_STATUSES: readonly JobStatus[] = ["QUEUED", "RUNNING"];

export const jobTypeSchema = z.enum(["OSM_SEARCH", "CSV_IMPORT", "AUDIT", "RADAR", "DIAGNOSTIC", "BACKUP_RESTORE"]);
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

/** Resumo de uma importação de CSV (o arquivo bruto não é guardado). */
export const importJobPayloadSchema = z.object({
  fileName: z.string().max(200),
  fileHash: z.string().regex(/^[0-9a-f]{64}$/),
  origin: z.string(),
  encoding: z.enum(["utf-8", "windows-1252"]),
  delimiter: z.enum([";", ","]),
  totalRows: z.number().int().min(0),
  validRows: z.number().int().min(0),
  rejectedRows: z.number().int().min(0),
  ignoredColumns: z.array(z.string()),
  declaredBy: z.uuid(),
  declaredAt: z.iso.datetime(),
});
export type ImportJobPayload = z.infer<typeof importJobPayloadSchema>;

/** Declaração exigida no envio do CSV (docs/DATA-SOURCES.md). */
export const importDeclarationSchema = z.object({
  origin: z.string().trim().min(10, "Descreva a origem dos dados (mínimo 10 caracteres)").max(500),
  authorized: z.literal("true", { error: "Confirme que tem autorização e base legal para usar os dados" }),
});

/** Linha validada e com cidade resolvida, entregue ao worker. */
export const importInputRowSchema = z.object({
  line: z.number().int().min(2),
  name: z.string().min(1).max(200),
  nameNormalized: z.string().min(1),
  cnpj: z.string().regex(/^[0-9]{14}$/).nullable(),
  website: z.string().nullable(),
  domain: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  street: z.string().nullable(),
  houseNumber: z.string().nullable(),
  district: z.string().nullable(),
  postcode: z.string().nullable(),
  municipalityId: municipalityIdSchema.nullable(),
  niche: nicheCodeSchema.nullable(),
});
export type ImportInputRow = z.infer<typeof importInputRowSchema>;

export const AUDIT_LIMITS = { maxLeadsPerJob: 200, skipIfAuditedWithinDays: 7 } as const;

/** Auditoria de sites (E05): leads escolhidos na criação do job. */
export const auditJobPayloadSchema = z.object({
  leadIds: z.array(z.uuid()).min(1).max(AUDIT_LIMITS.maxLeadsPerJob),
});
export type AuditJobPayload = z.infer<typeof auditJobPayloadSchema>;

export const auditJobResultSchema = z.object({
  audited: z.number().int().min(0),
  inconclusive: z.number().int().min(0),
  skippedNoWebsite: z.number().int().min(0),
  evidences: z.number().int().min(0),
  /** Evidências que contradizem uma verificada e foram para revisão (E06); ausente em jobs antigos. */
  conflicts: z.number().int().min(0).default(0),
});
export type AuditJobResult = z.infer<typeof auditJobResultSchema>;

export const bulkAuditBodySchema = z.strictObject({
  limit: z.number().int().min(1).max(AUDIT_LIMITS.maxLeadsPerJob).default(AUDIT_LIMITS.maxLeadsPerJob),
});
export type BulkAuditBody = z.infer<typeof bulkAuditBodySchema>;

/** Radar semanal (E07): perfil e semana (segunda-feira, horário de São Paulo). */
export const radarJobPayloadSchema = z.object({
  profileId: z.uuid(),
  weekStart: z.iso.date(),
});
export type RadarJobPayload = z.infer<typeof radarJobPayloadSchema>;

export const radarJobResultSchema = z.object({
  runId: z.uuid(),
  candidates: z.number().int().min(0),
  items: z.number().int().min(0),
});
export type RadarJobResult = z.infer<typeof radarJobResultSchema>;

/** Diagnóstico em PDF (E10). */
export const diagnosticJobPayloadSchema = z.object({ diagnosticId: z.uuid(), versionId: z.uuid() });
export type DiagnosticJobPayload = z.infer<typeof diagnosticJobPayloadSchema>;

export const diagnosticJobResultSchema = z.object({
  versionId: z.uuid(),
  version: z.number().int().min(1),
  issues: z.number().int().min(0),
  pdfBytes: z.number().int().min(0),
});
export type DiagnosticJobResult = z.infer<typeof diagnosticJobResultSchema>;

const jobBaseShape = {
  id: z.uuid(),
  status: jobStatusSchema,
  progress: z.object({ total: z.number().int().min(0), processed: z.number().int().min(0) }),
  errors: z.array(jobErrorSchema),
  attempts: z.number().int().min(0),
  cancelRequested: z.boolean(),
  createdAt: z.iso.datetime(),
  startedAt: z.iso.datetime().nullable(),
  finishedAt: z.iso.datetime().nullable(),
};

export const jobSchema = z.discriminatedUnion("type", [
  z.object({
    ...jobBaseShape,
    type: z.literal("OSM_SEARCH"),
    payload: createSearchJobBodySchema,
    result: jobResultSchema.nullable(),
  }),
  z.object({
    ...jobBaseShape,
    type: z.literal("CSV_IMPORT"),
    payload: importJobPayloadSchema,
    result: jobResultSchema.nullable(),
  }),
  z.object({ ...jobBaseShape, type: z.literal("AUDIT"), payload: auditJobPayloadSchema, result: auditJobResultSchema.nullable() }),
  z.object({ ...jobBaseShape, type: z.literal("RADAR"), payload: radarJobPayloadSchema, result: radarJobResultSchema.nullable() }),
  z.object({
    ...jobBaseShape,
    type: z.literal("DIAGNOSTIC"),
    payload: diagnosticJobPayloadSchema,
    result: diagnosticJobResultSchema.nullable(),
  }),
  z.object({
    ...jobBaseShape,
    type: z.literal("BACKUP_RESTORE"),
    payload: backupRestorePayloadSchema,
    result: backupRestoreResultSchema.nullable(),
  }),
]);
export type Job = z.infer<typeof jobSchema>;

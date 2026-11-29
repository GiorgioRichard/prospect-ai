import { DIAGNOSTIC_MAX_EVIDENCES } from "@prospect-ai/domain";
import { z } from "zod";
import { uniqueArray } from "./arrays.js";

/** POST /leads/:id/diagnostics: evidências aprovadas e vigentes escolhidas (API.md). */
export const createDiagnosticBodySchema = z.strictObject({
  evidenceIds: uniqueArray(z.uuid(), "evidências").pipe(z.array(z.uuid()).max(DIAGNOSTIC_MAX_EVIDENCES)),
});
export type CreateDiagnosticBody = z.infer<typeof createDiagnosticBodySchema>;

/** POST /diagnostics/:id/shares (versão específica: versionId). Padrão 30 dias, máximo 90. */
export const createShareBodySchema = z.strictObject({
  versionId: z.uuid(),
  expiresAt: z.iso.datetime().optional(),
});
export type CreateShareBody = z.infer<typeof createShareBodySchema>;

export const shareStatusSchema = z.enum(["ACTIVE", "EXPIRED", "REVOKED"]);

export const shareSchema = z.object({
  id: z.uuid(),
  versionId: z.uuid(),
  version: z.number().int().min(1),
  status: shareStatusSchema,
  expiresAt: z.iso.datetime(),
  revokedAt: z.iso.datetime().nullable(),
  accessCount: z.number().int().min(0),
  lastAccessedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type Share = z.infer<typeof shareSchema>;

/** O token aparece só nesta resposta; o banco guarda apenas o hash (ADR-010). */
export const createShareResultSchema = z.object({
  share: shareSchema,
  token: z.string(),
  sharePath: z.string(),
});
export type CreateShareResult = z.infer<typeof createShareResultSchema>;

export const diagnosticVersionSchema = z.object({
  id: z.uuid(),
  version: z.number().int().min(1),
  status: z.enum(["PENDING", "READY", "FAILED"]),
  evidenceCount: z.number().int().min(1),
  issues: z.number().int().min(0).nullable(),
  pdfBytes: z.number().int().nullable(),
  pdfSha256: z.string().nullable(),
  jobId: z.uuid(),
  createdAt: z.iso.datetime(),
  readyAt: z.iso.datetime().nullable(),
  shares: z.array(shareSchema),
});
export type DiagnosticVersion = z.infer<typeof diagnosticVersionSchema>;

export const leadDiagnosticSchema = z.object({
  id: z.uuid().nullable(),
  leadId: z.uuid(),
  currentVersion: z.number().int().min(0),
  versions: z.array(diagnosticVersionSchema),
});
export type LeadDiagnostic = z.infer<typeof leadDiagnosticSchema>;

export const diagnosticListItemSchema = z.object({
  id: z.uuid(),
  leadId: z.uuid(),
  leadName: z.string(),
  currentVersion: z.number().int().min(0),
  latestStatus: z.enum(["PENDING", "READY", "FAILED"]).nullable(),
  activeShares: z.number().int().min(0),
  totalAccesses: z.number().int().min(0),
  updatedAt: z.iso.datetime(),
});
export type DiagnosticListItem = z.infer<typeof diagnosticListItemSchema>;

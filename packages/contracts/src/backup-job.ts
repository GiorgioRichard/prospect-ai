import { BACKUP_CONFLICT_MODES } from "@prospect-ai/domain";
import { z } from "zod";

/** Partes do backup (E17) usadas pelo job BACKUP_RESTORE; separado de backup.ts para evitar ciclo com jobs.ts. */
const isoDate = z.iso.datetime();

export const backupConflictModeSchema = z.enum(BACKUP_CONFLICT_MODES);

export const backupCountsSchema = z.strictObject({
  profiles: z.number().int().min(0),
  jobs: z.number().int().min(0),
  leads: z.number().int().min(0),
  events: z.number().int().min(0),
});
export type BackupCounts = z.infer<typeof backupCountsSchema>;

/** Resumo de uma restauração (payload do job BACKUP_RESTORE). */
export const backupRestorePayloadSchema = z.object({
  fileName: z.string().max(200),
  fileHash: z.string().regex(/^[0-9a-f]{64}$/),
  sourceWorkspaceName: z.string(),
  exportedAt: isoDate,
  schemaVersion: z.number().int(),
  conflictMode: backupConflictModeSchema,
  counts: backupCountsSchema,
  requestedBy: z.uuid(),
  requestedAt: isoDate,
});
export type BackupRestorePayload = z.infer<typeof backupRestorePayloadSchema>;

export const backupRestoreResultSchema = z.object({
  profilesCreated: z.number().int().min(0),
  profilesUpdated: z.number().int().min(0),
  profilesSkipped: z.number().int().min(0),
  leadsCreated: z.number().int().min(0),
  leadsUpdated: z.number().int().min(0),
  leadsSkipped: z.number().int().min(0),
  possibleDuplicates: z.number().int().min(0),
  jobsRestored: z.number().int().min(0),
  jobsSkipped: z.number().int().min(0),
  eventsRestored: z.number().int().min(0),
  suppressionsRestored: z.number().int().min(0),
});
export type BackupRestoreResult = z.infer<typeof backupRestoreResultSchema>;

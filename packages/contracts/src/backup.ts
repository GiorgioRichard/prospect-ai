import {
  BACKUP_FORMAT,
  BACKUP_LIMITS,
  BACKUP_SCHEMA_VERSION,
  SUPPRESSION_CHANNELS,
  normalizeCompanyName,
  type DedupLead,
} from "@prospect-ai/domain";
import { z } from "zod";
import { uniqueArray } from "./arrays.js";
import { createSearchJobBodySchema, importJobPayloadSchema, jobErrorSchema, jobResultSchema } from "./jobs.js";
import { lostReasonSchema, pipelineStageSchema } from "./pipeline.js";
import { municipalityIdSchema, nicheCodeSchema, serviceCodeSchema } from "./profiles.js";
import { backupConflictModeSchema, backupCountsSchema, type BackupCounts } from "./backup-job.js";

/**
 * Arquivo de backup do workspace (E17; ADR-014). Sem segredos, tokens de compartilhamento, PDFs,
 * mensagens nem hashes de supressão (ADR-009): o opt-out vai só como canais marcados no lead.
 */
const text = (max: number) => z.string().max(max);
const isoDate = z.iso.datetime();

export const backupProfileSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  services: uniqueArray(serviceCodeSchema, "serviços"),
  niches: uniqueArray(nicheCodeSchema, "nichos"),
  municipalityIds: uniqueArray(municipalityIdSchema, "cidades"),
  createdAt: isoDate,
});
export type BackupProfile = z.infer<typeof backupProfileSchema>;

/** Status finais: jobs em andamento não entram no backup. */
export const backupJobStatusSchema = z.enum(["SUCCEEDED", "PARTIAL", "FAILED", "CANCELED"]);

const backupJobBase = {
  id: z.uuid(),
  status: backupJobStatusSchema,
  result: jobResultSchema.nullable(),
  errors: z.array(jobErrorSchema).max(100),
  createdAt: isoDate,
  startedAt: isoDate.nullable(),
  finishedAt: isoDate.nullable(),
};

/** Histórico de buscas e importações: parâmetros e resultado (as linhas do CSV não entram). */
export const backupJobSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...backupJobBase, type: z.literal("OSM_SEARCH"), payload: createSearchJobBodySchema }),
  z.strictObject({ ...backupJobBase, type: z.literal("CSV_IMPORT"), payload: importJobPayloadSchema }),
]);
export type BackupJob = z.infer<typeof backupJobSchema>;

export const backupLeadSourceSchema = z.strictObject({
  provider: z.string().min(1).max(40),
  externalId: z.string().min(1).max(200),
  license: text(100).nullable(),
  attributes: z.record(text(100), text(1000)).nullable(),
  observedAt: isoDate,
});

export const backupLeadEventSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("NOTE"), actorId: z.uuid().nullable(), createdAt: isoDate, text: z.string().min(1).max(2000) }),
  z.strictObject({
    type: z.literal("STAGE_CHANGED"),
    actorId: z.uuid().nullable(),
    createdAt: isoDate,
    from: pipelineStageSchema,
    to: pipelineStageSchema,
    lostReason: lostReasonSchema.nullable(),
    note: text(2000).nullable(),
  }),
]);
export type BackupLeadEvent = z.infer<typeof backupLeadEventSchema>;

export const backupLeadSchema = z.strictObject({
  /** ID no workspace de origem: só referencia o lead dentro do arquivo; o restaurado ganha ID novo. */
  id: z.uuid(),
  name: z.string().trim().min(1).max(200),
  niche: nicheCodeSchema.nullable(),
  municipalityId: municipalityIdSchema.nullable(),
  website: text(2048).nullable(),
  domain: text(253).nullable(),
  phone: text(40).nullable(),
  email: text(254).nullable(),
  street: text(300).nullable(),
  houseNumber: text(50).nullable(),
  district: text(200).nullable(),
  postcode: text(20).nullable(),
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
  cnpj: z.string().regex(/^[0-9]{14}$/).nullable(),
  stage: pipelineStageSchema,
  createdAt: isoDate,
  sources: z.array(backupLeadSourceSchema).max(BACKUP_LIMITS.maxSourcesPerLead),
  events: z.array(backupLeadEventSchema).max(BACKUP_LIMITS.maxEventsPerLead),
  /** Canais com opt-out no momento da exportação; a restauração recria a supressão. */
  optOut: z.array(z.enum(SUPPRESSION_CHANNELS)).max(SUPPRESSION_CHANNELS.length),
});
export type BackupLead = z.infer<typeof backupLeadSchema>;

/** Chaves de deduplicação do lead do arquivo (nome normalizado como na criação manual). */
export function toDedupLead(lead: BackupLead): DedupLead & { readonly id: string } {
  return {
    id: lead.id,
    cnpj: lead.cnpj,
    domain: lead.domain,
    phone: lead.phone,
    municipalityId: lead.municipalityId,
    nameNormalized: normalizeCompanyName(lead.name) || lead.name.toLowerCase(),
    sources: lead.sources,
  };
}

export const backupDataSchema = z.strictObject({
  profiles: z.array(backupProfileSchema).max(BACKUP_LIMITS.maxProfiles),
  jobs: z.array(backupJobSchema).max(BACKUP_LIMITS.maxJobs),
  leads: z.array(backupLeadSchema).max(BACKUP_LIMITS.maxLeads),
});
export type BackupData = z.infer<typeof backupDataSchema>;

export function countBackup(data: BackupData): BackupCounts {
  return {
    profiles: data.profiles.length,
    jobs: data.jobs.length,
    leads: data.leads.length,
    events: data.leads.reduce((sum, lead) => sum + lead.events.length, 0),
  };
}

export const backupFileSchema = z
  .strictObject({
    format: z.literal(BACKUP_FORMAT),
    schemaVersion: z.literal(BACKUP_SCHEMA_VERSION),
    exportedAt: isoDate,
    workspace: z.strictObject({ name: z.string().min(1).max(200) }),
    counts: backupCountsSchema,
    /** SHA-256 de `data` em JSON canônico (domínio: backupChecksum). */
    checksum: z.string().regex(/^[0-9a-f]{64}$/),
    data: backupDataSchema,
  })
  .superRefine((file, ctx) => {
    const counts = countBackup(file.data);
    for (const key of ["profiles", "jobs", "leads", "events"] as const) {
      if (counts[key] !== file.counts[key]) {
        ctx.addIssue({ code: "custom", path: ["counts", key], message: "Contagem diferente do conteúdo" });
      }
    }
    if (counts.events > BACKUP_LIMITS.maxEvents) {
      ctx.addIssue({ code: "custom", path: ["data", "leads"], message: `Mais de ${BACKUP_LIMITS.maxEvents} eventos` });
    }
    if (new Set(file.data.leads.map((l) => l.id)).size !== file.data.leads.length) {
      ctx.addIssue({ code: "custom", path: ["data", "leads"], message: "IDs de lead repetidos" });
    }
    if (new Set(file.data.jobs.map((j) => j.id)).size !== file.data.jobs.length) {
      ctx.addIssue({ code: "custom", path: ["data", "jobs"], message: "IDs de job repetidos" });
    }
    if (new Set(file.data.profiles.map((p) => p.name)).size !== file.data.profiles.length) {
      ctx.addIssue({ code: "custom", path: ["data", "profiles"], message: "Nomes de perfil repetidos" });
    }
  });
export type BackupFile = z.infer<typeof backupFileSchema>;

/** Campos do formulário de restauração (o arquivo vai junto, em multipart). */
export const restoreBackupFieldsSchema = z.object({
  conflictMode: backupConflictModeSchema,
  confirm: z.literal("true", { error: "Confirme a restauração" }),
});
export type RestoreBackupFields = z.infer<typeof restoreBackupFieldsSchema>;

const MAX_SAMPLES = 20;

/** Prévia da restauração: nada é gravado. */
export const backupPreviewSchema = z.object({
  source: z.object({ workspaceName: z.string(), exportedAt: isoDate, schemaVersion: z.number().int() }),
  fileHash: z.string().regex(/^[0-9a-f]{64}$/),
  profiles: z.object({ total: z.number().int(), new: z.number().int(), existing: z.number().int() }),
  leads: z.object({
    total: z.number().int(),
    new: z.number().int(),
    duplicates: z.number().int(),
    possibleDuplicates: z.number().int(),
  }),
  jobs: z.object({ total: z.number().int(), new: z.number().int(), alreadyRestored: z.number().int() }),
  events: z.number().int(),
  optOuts: z.number().int(),
  /** Até 20 exemplos de duplicados (nome no arquivo e nome atual no workspace). */
  duplicateSamples: z
    .array(
      z.object({
        name: z.string(),
        existingName: z.string(),
        reason: z.enum(["SOURCE", "CNPJ", "DOMAIN", "PHONE", "NAME_AND_CITY"]),
      }),
    )
    .max(MAX_SAMPLES),
  existingProfileNames: z.array(z.string()).max(BACKUP_LIMITS.maxProfiles),
});
export type BackupPreview = z.infer<typeof backupPreviewSchema>;
export const BACKUP_PREVIEW_MAX_SAMPLES = MAX_SAMPLES;


import { createHash } from "node:crypto";
import type { Request } from "express";
import { Router } from "express";
import { z } from "zod";
import {
  BACKUP_PREVIEW_MAX_SAMPLES,
  backupFileSchema,
  backupJobSchema,
  countBackup,
  restoreBackupFieldsSchema,
  toDedupLead,
  type BackupData,
  type BackupFile,
  type BackupJob,
  type BackupLead,
  type BackupLeadEvent,
  type BackupPreview,
  type BackupRestorePayload,
} from "@prospect-ai/contracts";
import {
  loadRestoreState,
  unknownMunicipalityIds,
  withUserContext,
  type PrismaClient,
  type RestoreState,
  type TenantTx,
} from "@prospect-ai/db";
import {
  BACKUP_FORMAT,
  BACKUP_LIMITS,
  BACKUP_SCHEMA_VERSION,
  LeadDedupIndex,
  backupChecksum,
  canManageBackups,
  leadContactHashes,
  planLeadRestore,
  type SuppressionChannel,
} from "@prospect-ai/domain";
import { getUserId } from "./auth.js";
import { HttpError } from "./http-error.js";
import { createJobIdempotent, readIdempotencyKey, toJob } from "./jobs.js";
import { readMultipart } from "./multipart.js";
import { requireActorRole } from "./tenant.js";
import { parseInput } from "./validation.js";

const workspaceParamsSchema = z.object({ workspaceId: z.uuid() });
const JOB_TYPE = "BACKUP_RESTORE";
const EXPORTED_JOB_TYPES = ["OSM_SEARCH", "CSV_IMPORT"];
const FINAL_STATUSES = ["SUCCEEDED", "PARTIAL", "FAILED", "CANCELED"];
const EXPORTED_EVENT_TYPES = ["NOTE", "STAGE_CHANGED"];

async function requireBackupManager(tx: TenantTx, workspaceId: string, userId: string): Promise<void> {
  const role = await requireActorRole(tx, workspaceId, userId);
  if (!canManageBackups(role)) throw new HttpError("FORBIDDEN", "Apenas proprietários e administradores fazem backup e restauração");
}

// ---------------------------------------------------------------- exportação

const eventPayloadSchema = z.object({
  text: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  lostReason: z.string().nullable().optional(),
  note: z.string().nullable().optional(),
  restored: z.object({ originalActorId: z.uuid().nullable() }).optional(),
});

/** Evento do histórico no formato do arquivo; restaurado de outro backup mantém o autor original. */
function toBackupEvent(row: { type: string; actorId: string | null; payload: unknown; createdAt: Date }): BackupLeadEvent | null {
  const payload = eventPayloadSchema.safeParse(row.payload);
  if (!payload.success) return null;
  const actorId = payload.data.restored ? payload.data.restored.originalActorId : row.actorId;
  const base = { actorId, createdAt: row.createdAt.toISOString() };
  if (row.type === "NOTE" && payload.data.text) return { type: "NOTE", ...base, text: payload.data.text };
  if (row.type === "STAGE_CHANGED") {
    const parsed = z
      .object({ from: z.string(), to: z.string(), lostReason: z.string().nullable(), note: z.string().nullable() })
      .safeParse(payload.data);
    if (!parsed.success) return null;
    return { type: "STAGE_CHANGED", ...base, ...parsed.data } as BackupLeadEvent;
  }
  return null;
}

async function buildBackup(tx: TenantTx, workspaceId: string, suppressionKey: string): Promise<BackupFile> {
  const org = await tx.organization.findUniqueOrThrow({ where: { id: workspaceId }, select: { name: true } });

  const [leadCount, eventCount] = await Promise.all([
    tx.lead.count({ where: { organizationId: workspaceId } }),
    tx.leadEvent.count({ where: { organizationId: workspaceId, type: { in: EXPORTED_EVENT_TYPES } } }),
  ]);
  if (leadCount > BACKUP_LIMITS.maxLeads || eventCount > BACKUP_LIMITS.maxEvents) {
    throw new HttpError(
      "CONFLICT",
      `O backup cobre até ${BACKUP_LIMITS.maxLeads.toLocaleString("pt-BR")} leads e ${BACKUP_LIMITS.maxEvents.toLocaleString("pt-BR")} registros de histórico; este workspace passa disso.`,
    );
  }

  const [profiles, jobs, leads, suppressions] = await Promise.all([
    tx.commercialProfile.findMany({
      where: { organizationId: workspaceId },
      orderBy: { createdAt: "asc" },
      take: BACKUP_LIMITS.maxProfiles,
      select: { name: true, services: true, niches: true, createdAt: true, regions: { select: { municipalityId: true } } },
    }),
    // Os mais recentes, até o limite (docs/API.md); jobs em andamento não entram.
    tx.job.findMany({
      where: { organizationId: workspaceId, type: { in: EXPORTED_JOB_TYPES }, status: { in: FINAL_STATUSES } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: BACKUP_LIMITS.maxJobs,
      select: {
        id: true,
        type: true,
        status: true,
        payload: true,
        result: true,
        errors: true,
        createdAt: true,
        startedAt: true,
        finishedAt: true,
      },
    }),
    tx.lead.findMany({
      where: { organizationId: workspaceId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        name: true,
        niche: true,
        municipalityId: true,
        website: true,
        domain: true,
        phone: true,
        email: true,
        street: true,
        houseNumber: true,
        district: true,
        postcode: true,
        latitude: true,
        longitude: true,
        cnpj: true,
        stage: true,
        createdAt: true,
        sources: {
          orderBy: { observedAt: "asc" },
          take: BACKUP_LIMITS.maxSourcesPerLead,
          select: { provider: true, externalId: true, license: true, attributes: true, observedAt: true },
        },
        events: {
          where: { type: { in: EXPORTED_EVENT_TYPES } },
          orderBy: { createdAt: "asc" },
          take: BACKUP_LIMITS.maxEventsPerLead,
          select: { type: true, actorId: true, payload: true, createdAt: true },
        },
      },
    }),
    tx.suppression.findMany({ where: { organizationId: workspaceId }, select: { channel: true, contactHash: true } }),
  ]);

  const suppressed = new Set(suppressions.map((s) => `${s.channel}|${s.contactHash}`));
  const attributesSchema = z.record(z.string(), z.string());

  const data: BackupData = {
    profiles: profiles.map((p) => ({
      name: p.name,
      services: p.services,
      niches: p.niches,
      municipalityIds: p.regions.map((r) => r.municipalityId),
      createdAt: p.createdAt.toISOString(),
    })) as BackupData["profiles"],
    jobs: jobs
      .reverse()
      .map((j) =>
        backupJobSchema.safeParse({
          id: j.id,
          type: j.type,
          status: j.status,
          payload: j.payload,
          result: j.result ?? null,
          errors: j.errors,
          createdAt: j.createdAt.toISOString(),
          startedAt: j.startedAt?.toISOString() ?? null,
          finishedAt: j.finishedAt?.toISOString() ?? null,
        }),
      )
      .flatMap((r): BackupJob[] => (r.success ? [r.data] : [])),
    leads: leads.map(({ sources, events, createdAt, ...lead }): BackupLead => {
      const optOut: SuppressionChannel[] = leadContactHashes(suppressionKey, lead)
        .filter((h) => suppressed.has(`${h.channel}|${h.hash}`))
        .map((h) => h.channel);
      return {
        ...lead,
        stage: lead.stage as BackupLead["stage"],
        niche: lead.niche as BackupLead["niche"],
        createdAt: createdAt.toISOString(),
        sources: sources.map((s) => {
          const attributes = attributesSchema.safeParse(s.attributes);
          return {
            provider: s.provider,
            externalId: s.externalId,
            license: s.license,
            attributes: attributes.success ? attributes.data : null,
            observedAt: s.observedAt.toISOString(),
          };
        }),
        events: events.flatMap((e) => {
          const event = toBackupEvent(e);
          return event ? [event] : [];
        }),
        optOut,
      };
    }),
  };

  const file = {
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    workspace: { name: org.name },
    counts: countBackup(data),
    checksum: backupChecksum(data),
    data,
  };
  // Autoverificação: o arquivo gerado precisa passar na mesma validação da restauração.
  const parsed = backupFileSchema.safeParse(file);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    console.error(`[api] backup inválido na exportação: ${issue?.path.join(".") ?? "?"}`);
    throw new HttpError("CONFLICT", "Há dados neste workspace fora do formato do backup; fale com o suporte.");
  }
  return file;
}

// ---------------------------------------------------------------- arquivo enviado

interface BackupUpload {
  readonly file: BackupFile;
  readonly fileHash: string;
  readonly fileName: string;
  readonly fields: Record<string, string>;
}

/** Lê o multipart, valida formato e limites com Zod e confere o checksum. Não grava nada. */
async function readBackupUpload(req: Request): Promise<BackupUpload> {
  const form = await readMultipart(req, BACKUP_LIMITS.maxBytes);
  if (!form.file || form.file.bytes.length === 0) throw new HttpError("INVALID_INPUT", "Envie o arquivo de backup (.json)");

  let raw: unknown;
  try {
    const text = Buffer.from(form.file.bytes).toString("utf8");
    // Ignora o BOM que alguns editores acrescentam.
    raw = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    throw new HttpError("INVALID_INPUT", "O arquivo não é um JSON válido");
  }
  const parsed = backupFileSchema.safeParse(raw);
  if (!parsed.success) {
    throw new HttpError(
      "INVALID_INPUT",
      "O arquivo não é um backup válido do Prospect AI (ou é de uma versão não suportada)",
      parsed.error.issues.slice(0, 10).map((issue) => ({ path: issue.path.join("."), message: issue.message })),
    );
  }
  const rawData = (raw as { data: unknown }).data;
  if (backupChecksum(rawData) !== parsed.data.checksum) {
    throw new HttpError("INVALID_INPUT", "O arquivo foi alterado ou está corrompido (checksum não confere)");
  }
  return {
    file: parsed.data,
    fileHash: createHash("sha256").update(form.file.bytes).digest("hex"),
    fileName: form.file.name,
    fields: form.fields,
  };
}

/** Todos os códigos IBGE citados no arquivo precisam existir. */
async function requireKnownMunicipalities(tx: TenantTx, data: BackupData): Promise<void> {
  const ids = [
    ...data.profiles.flatMap((p) => p.municipalityIds),
    ...data.jobs.flatMap((j) => (j.type === "OSM_SEARCH" ? j.payload.municipalityIds : [])),
    ...data.leads.flatMap((l) => (l.municipalityId === null ? [] : [l.municipalityId])),
  ];
  const unknown = await unknownMunicipalityIds(tx, ids);
  if (unknown.length > 0) {
    throw new HttpError("INVALID_INPUT", "O arquivo cita cidades que não existem na lista do IBGE", unknown.slice(0, 10).map((id) => ({ path: "municipalityId", value: id })));
  }
}

/** Prévia: mesma deduplicação do worker, sem gravar. */
export function previewRestore(file: BackupFile, state: RestoreState, fileHash: string): BackupPreview {
  const existingProfiles = new Set(state.profiles.map((p) => p.name));
  const index = new LeadDedupIndex();
  const names = new Map<string, string>();
  for (const lead of state.leads) {
    index.add(lead, lead.id);
    names.set(lead.id, lead.name);
  }
  for (const lead of file.data.leads) if (!names.has(lead.id)) names.set(lead.id, lead.name);

  const plan = planLeadRestore(index, file.data.leads.map(toDedupLead));
  const samples: BackupPreview["duplicateSamples"] = [];
  let duplicates = 0;
  let possible = 0;
  file.data.leads.forEach((lead, i) => {
    const match = plan[i]?.match;
    if (!match || match.kind === "NEW") return;
    if (match.kind === "DUPLICATE") duplicates++;
    else possible++;
    if (samples.length < BACKUP_PREVIEW_MAX_SAMPLES) {
      samples.push({
        name: lead.name,
        existingName: names.get(match.leadId) ?? "",
        reason: match.kind === "DUPLICATE" ? match.reason : "NAME_AND_CITY",
      });
    }
  });

  const counts = countBackup(file.data);
  const restoredJobs = file.data.jobs.filter((j) => state.restoredJobIds.has(j.id)).length;
  const matchedProfiles = file.data.profiles.filter((p) => existingProfiles.has(p.name)).map((p) => p.name);
  return {
    source: { workspaceName: file.workspace.name, exportedAt: file.exportedAt, schemaVersion: file.schemaVersion },
    fileHash,
    profiles: { total: counts.profiles, new: counts.profiles - matchedProfiles.length, existing: matchedProfiles.length },
    leads: { total: counts.leads, new: counts.leads - duplicates - possible, duplicates, possibleDuplicates: possible },
    jobs: { total: counts.jobs, new: counts.jobs - restoredJobs, alreadyRestored: restoredJobs },
    events: counts.events,
    optOuts: file.data.leads.filter((l) => l.optOut.length > 0).length,
    duplicateSamples: samples,
    existingProfileNames: matchedProfiles,
  };
}

/** Backup do workspace (E17; ADR-014): exportar, prever e restaurar. Só OWNER/ADMIN. */
export function createBackupRouter(prisma: PrismaClient, suppressionKey: string): Router {
  const router = Router({ mergeParams: true });

  router.get("/backup", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const file = await withUserContext(
      prisma,
      userId,
      async (tx) => {
        await requireBackupManager(tx, workspaceId, userId);
        return buildBackup(tx, workspaceId, suppressionKey);
      },
      { timeoutMs: 60_000 },
    );
    const date = file.exportedAt.slice(0, 10);
    res
      .status(200)
      .type("application/json; charset=utf-8")
      .setHeader("Content-Disposition", `attachment; filename="prospect-ai-backup-${date}.json"`)
      .send(JSON.stringify(file));
  });

  router.post("/backup/preview", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    // Autoriza antes de ler o arquivo.
    await withUserContext(prisma, userId, (tx) => requireBackupManager(tx, workspaceId, userId));
    const upload = await readBackupUpload(req);
    const preview = await withUserContext(
      prisma,
      userId,
      async (tx) => {
        await requireBackupManager(tx, workspaceId, userId);
        await requireKnownMunicipalities(tx, upload.file.data);
        return previewRestore(upload.file, await loadRestoreState(tx, workspaceId), upload.fileHash);
      },
      { timeoutMs: 30_000 },
    );
    res.json(preview);
  });

  router.post("/backup/restore", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const idempotencyKey = readIdempotencyKey(req);
    await withUserContext(prisma, userId, (tx) => requireBackupManager(tx, workspaceId, userId));
    const upload = await readBackupUpload(req);
    const fields = parseInput(restoreBackupFieldsSchema, upload.fields);

    const hash = createHash("sha256").update(`${upload.fileHash}|${fields.conflictMode}`).digest("hex");
    const job = await createJobIdempotent(
      prisma,
      userId,
      { organizationId: workspaceId, type: JOB_TYPE, idempotencyKey },
      hash,
      async (tx) => {
        await requireBackupManager(tx, workspaceId, userId);
        await requireKnownMunicipalities(tx, upload.file.data);
        const payload: BackupRestorePayload = {
          fileName: upload.fileName,
          fileHash: upload.fileHash,
          sourceWorkspaceName: upload.file.workspace.name,
          exportedAt: upload.file.exportedAt,
          schemaVersion: upload.file.schemaVersion,
          conflictMode: fields.conflictMode,
          counts: upload.file.counts,
          requestedBy: userId,
          requestedAt: new Date().toISOString(),
        };
        return { payload, input: upload.file.data };
      },
    );
    res.status(202).json(toJob(job));
  });

  return router;
}

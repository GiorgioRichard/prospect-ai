import { createHash, randomUUID } from "node:crypto";
import {
  backupDataSchema,
  backupRestorePayloadSchema,
  toDedupLead,
  type BackupData,
  type BackupLead,
  type BackupLeadEvent,
  type BackupRestorePayload,
  type BackupRestoreResult,
} from "@prospect-ai/contracts";
import { RESTORED_JOB_KEY_PREFIX, loadRestoreState, withUserContext, type Prisma, type TenantTx } from "@prospect-ai/db";
import {
  LeadDedupIndex,
  canManageBackups,
  canonicalJson,
  leadContactHashes,
  leadFieldPatch,
  normalizeCompanyName,
  planLeadRestore,
  unionValues,
  type BackupConflictMode,
} from "@prospect-ai/domain";
import { completeJob, heartbeat, type ClaimedJob } from "./queue.js";
import type { SearchJobDeps, SearchJobOutcome } from "./search-job.js";

/** Tempo máximo da transação única (5.000 leads levam poucos segundos; folga para máquinas lentas). */
export const RESTORE_TRANSACTION_TIMEOUT_MS = 5 * 60 * 1000;
const CHUNK = 1000;

const FILLABLE = [
  "niche",
  "municipalityId",
  "website",
  "domain",
  "phone",
  "email",
  "street",
  "houseNumber",
  "district",
  "postcode",
  "latitude",
  "longitude",
  "cnpj",
] as const;
type Fillable = (typeof FILLABLE)[number];

class RestoreForbiddenError extends Error {}

function emptyResult(): BackupRestoreResult {
  return {
    profilesCreated: 0,
    profilesUpdated: 0,
    profilesSkipped: 0,
    leadsCreated: 0,
    leadsUpdated: 0,
    leadsSkipped: 0,
    possibleDuplicates: 0,
    jobsRestored: 0,
    jobsSkipped: 0,
    eventsRestored: 0,
    suppressionsRestored: 0,
  };
}

async function inChunks<T>(rows: readonly T[], write: (chunk: T[]) => Promise<unknown>): Promise<void> {
  for (let i = 0; i < rows.length; i += CHUNK) await write(rows.slice(i, i + CHUNK));
}

interface RestoreContext {
  readonly tx: TenantTx;
  readonly organizationId: string;
  readonly userId: string;
  readonly jobId: string;
  readonly payload: BackupRestorePayload;
  readonly mode: BackupConflictMode;
  readonly suppressionKey: string;
  readonly result: BackupRestoreResult;
}

async function restoreProfiles(ctx: RestoreContext, data: BackupData, existing: Awaited<ReturnType<typeof loadRestoreState>>["profiles"]) {
  const { tx, organizationId, userId, mode, result } = ctx;
  const byName = new Map(existing.map((p) => [p.name, p]));
  for (const profile of data.profiles) {
    const current = byName.get(profile.name);
    if (!current) {
      const created = await tx.commercialProfile.create({
        data: {
          organizationId,
          name: profile.name,
          services: profile.services,
          niches: profile.niches,
          createdBy: userId,
          updatedBy: userId,
        },
        select: { id: true },
      });
      await tx.profileRegion.createMany({
        data: profile.municipalityIds.map((municipalityId) => ({ organizationId, profileId: created.id, municipalityId })),
      });
      result.profilesCreated++;
      continue;
    }
    if (mode === "KEEP") {
      result.profilesSkipped++;
      continue;
    }
    const services = mode === "FILL" ? unionValues(current.services, profile.services) : profile.services;
    const niches = mode === "FILL" ? unionValues(current.niches, profile.niches) : profile.niches;
    const regions = mode === "FILL" ? unionValues(current.municipalityIds, profile.municipalityIds) : profile.municipalityIds;
    const same = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((v) => b.includes(v));
    if (same(services, current.services) && same(niches, current.niches) && same(regions, current.municipalityIds)) {
      result.profilesSkipped++;
      continue;
    }
    await tx.commercialProfile.update({
      where: { id: current.id },
      data: { services, niches, updatedBy: userId, version: { increment: 1 } },
    });
    await tx.profileRegion.deleteMany({ where: { organizationId, profileId: current.id, municipalityId: { notIn: regions } } });
    const toAdd = regions.filter((id) => !current.municipalityIds.includes(id));
    if (toAdd.length > 0) {
      await tx.profileRegion.createMany({
        data: toAdd.map((municipalityId) => ({ organizationId, profileId: current.id, municipalityId })),
      });
    }
    result.profilesUpdated++;
  }
}

async function restoreJobs(ctx: RestoreContext, data: BackupData, restoredJobIds: ReadonlySet<string>) {
  const { tx, organizationId, userId, result } = ctx;
  const rows: Prisma.JobCreateManyInput[] = [];
  for (const job of data.jobs) {
    if (restoredJobIds.has(job.id)) {
      result.jobsSkipped++;
      continue;
    }
    const total = job.type === "CSV_IMPORT" ? job.payload.validRows : 0;
    rows.push({
      organizationId,
      type: job.type,
      status: job.status,
      idempotencyKey: `${RESTORED_JOB_KEY_PREFIX}${job.id}`,
      payloadHash: createHash("sha256").update(canonicalJson(job.payload)).digest("hex"),
      payload: job.payload,
      ...(job.result === null ? {} : { result: job.result }),
      errors: job.errors,
      progress: { total, processed: total },
      createdBy: userId,
      createdAt: new Date(job.createdAt),
      startedAt: job.startedAt === null ? null : new Date(job.startedAt),
      finishedAt: job.finishedAt === null ? null : new Date(job.finishedAt),
    });
  }
  await inChunks(rows, (chunk) => tx.job.createMany({ data: chunk }));
  result.jobsRestored += rows.length;
}

function restoredEvent(ctx: RestoreContext, leadId: string, event: BackupLeadEvent): Prisma.LeadEventCreateManyInput {
  const restored = { originalActorId: event.actorId, jobId: ctx.jobId };
  const payload =
    event.type === "NOTE"
      ? { text: event.text, restored }
      : { from: event.from, to: event.to, lostReason: event.lostReason, note: event.note, restored };
  // O RLS exige que o autor do registro seja quem grava (quem restaurou); o autor original fica no payload.
  return { organizationId: ctx.organizationId, leadId, actorId: ctx.userId, type: event.type, payload, createdAt: new Date(event.createdAt) };
}

function markerEvent(ctx: RestoreContext, leadId: string, outcome: "CREATED" | "UPDATED"): Prisma.LeadEventCreateManyInput {
  return {
    organizationId: ctx.organizationId,
    leadId,
    actorId: ctx.userId,
    type: "BACKUP_RESTORED",
    payload: {
      sourceWorkspaceName: ctx.payload.sourceWorkspaceName,
      exportedAt: ctx.payload.exportedAt,
      outcome,
      jobId: ctx.jobId,
    },
  };
}

async function restoreLeads(ctx: RestoreContext, data: BackupData, state: Awaited<ReturnType<typeof loadRestoreState>>) {
  const { tx, organizationId, userId, mode, result } = ctx;
  const index = new LeadDedupIndex();
  for (const lead of state.leads) index.add(lead, lead.id);
  const existingIds = new Set(state.leads.map((l) => l.id));
  const knownSources = new Set(state.leads.flatMap((l) => l.sources.map((s) => `${s.provider}|${s.externalId}`)));
  const plan = planLeadRestore(index, data.leads.map(toDedupLead));

  /** ID do arquivo -> ID no workspace (leads novos). */
  const newIds = new Map<string, string>();
  const leadRows: Prisma.LeadCreateManyInput[] = [];
  const sourceRows: Prisma.LeadSourceCreateManyInput[] = [];
  const eventRows: Prisma.LeadEventCreateManyInput[] = [];
  const duplicateRows: Prisma.LeadDuplicateCandidateCreateManyInput[] = [];
  const updates: { lead: BackupLead; targetId: string }[] = [];
  /** Lead de destino de cada lead do arquivo (para recriar a supressão). */
  const targets: { lead: BackupLead; targetId: string }[] = [];

  const addSources = (lead: BackupLead, leadId: string) => {
    for (const s of lead.sources) {
      const key = `${s.provider}|${s.externalId}`;
      if (knownSources.has(key)) continue;
      knownSources.add(key);
      sourceRows.push({
        organizationId,
        leadId,
        provider: s.provider,
        externalId: s.externalId,
        license: s.license,
        ...(s.attributes === null ? {} : { attributes: s.attributes }),
        observedAt: new Date(s.observedAt),
      });
    }
  };

  data.leads.forEach((lead, i) => {
    const match = plan[i]?.match ?? { kind: "NEW" as const };
    if (match.kind === "DUPLICATE") {
      const targetId = existingIds.has(match.leadId) ? match.leadId : newIds.get(match.leadId);
      if (targetId) targets.push({ lead, targetId });
      // Repetido dentro do próprio arquivo ou modo KEEP: nada a gravar no lead.
      if (mode === "KEEP" || !targetId || !existingIds.has(targetId)) result.leadsSkipped++;
      else updates.push({ lead, targetId });
      return;
    }
    const id = randomUUID();
    newIds.set(lead.id, id);
    targets.push({ lead, targetId: id });
    const { sources: _s, events, optOut: _o, id: _id, createdAt, ...fields } = lead;
    leadRows.push({
      ...fields,
      id,
      organizationId,
      nameNormalized: normalizeCompanyName(lead.name) || lead.name.toLowerCase(),
      createdAt: new Date(createdAt),
    });
    addSources(lead, id);
    for (const event of events) eventRows.push(restoredEvent(ctx, id, event));
    result.eventsRestored += events.length;
    eventRows.push(markerEvent(ctx, id, "CREATED"));
    result.leadsCreated++;
    if (match.kind === "POSSIBLE_DUPLICATE") {
      const existingLeadId = existingIds.has(match.leadId) ? match.leadId : newIds.get(match.leadId);
      if (existingLeadId) duplicateRows.push({ organizationId, leadId: id, existingLeadId, reason: "NAME_AND_CITY" });
      result.possibleDuplicates++;
    }
  });

  await inChunks(leadRows, (chunk) => tx.lead.createMany({ data: chunk }));

  // Leads já existentes: FILL completa vazios; REPLACE troca campos e etapa (sempre com evento).
  if (updates.length > 0) {
    const ids = updates.map((u) => u.targetId);
    const [currentRows, currentEvents] = await Promise.all([
      tx.lead.findMany({
        where: { organizationId, id: { in: ids } },
        select: { id: true, stage: true, ...Object.fromEntries(FILLABLE.map((f) => [f, true])) } as Record<"id" | "stage" | Fillable, true>,
      }),
      tx.leadEvent.findMany({
        where: { organizationId, leadId: { in: ids }, type: { in: ["NOTE", "STAGE_CHANGED"] } },
        select: { leadId: true, type: true, createdAt: true },
      }),
    ]);
    const current = new Map(currentRows.map((r) => [r.id, r as unknown as Record<Fillable, string | number | null> & { stage: string }]));
    const seenEvents = new Set(currentEvents.map((e) => `${e.leadId}|${e.type}|${e.createdAt.toISOString()}`));

    for (const { lead, targetId } of updates) {
      const row = current.get(targetId);
      if (!row) continue;
      const patch = leadFieldPatch(mode, row, lead as unknown as Record<Fillable, string | number | null>, FILLABLE);
      let changed = Object.keys(patch).length > 0;
      const stageChange = mode === "REPLACE" && row.stage !== lead.stage;
      if (changed || stageChange) {
        await tx.lead.update({
          where: { id: targetId },
          data: { ...(patch as Prisma.LeadUncheckedUpdateInput), ...(stageChange ? { stage: lead.stage, version: { increment: 1 } } : {}) },
        });
      }
      if (stageChange) {
        eventRows.push({
          organizationId,
          leadId: targetId,
          actorId: userId,
          type: "STAGE_CHANGED",
          payload: { from: row.stage, to: lead.stage, lostReason: null, note: "Restaurado do backup" },
        });
        changed = true;
      }
      const before = sourceRows.length;
      addSources(lead, targetId);
      if (sourceRows.length > before) changed = true;
      for (const event of lead.events) {
        const key = `${targetId}|${event.type}|${new Date(event.createdAt).toISOString()}`;
        if (seenEvents.has(key)) continue;
        seenEvents.add(key);
        eventRows.push(restoredEvent(ctx, targetId, event));
        result.eventsRestored++;
        changed = true;
      }
      if (changed) {
        eventRows.push(markerEvent(ctx, targetId, "UPDATED"));
        result.leadsUpdated++;
      } else {
        result.leadsSkipped++;
      }
    }
  }

  await inChunks(sourceRows, (chunk) => tx.leadSource.createMany({ data: chunk }));
  await inChunks(eventRows, (chunk) => tx.leadEvent.createMany({ data: chunk }));
  await inChunks(duplicateRows, (chunk) => tx.leadDuplicateCandidate.createMany({ data: chunk, skipDuplicates: true }));

  // Opt-out vale sempre, em qualquer modo: recria a supressão com a chave deste ambiente (ADR-009).
  const suppressions: Prisma.SuppressionCreateManyInput[] = [];
  const suppressedLeads = new Set<string>();
  for (const { lead, targetId } of targets) {
    if (lead.optOut.length === 0) continue;
    for (const h of leadContactHashes(ctx.suppressionKey, lead)) {
      if (!lead.optOut.includes(h.channel)) continue;
      suppressions.push({ organizationId, channel: h.channel, contactHash: h.hash, reason: "OPT_OUT_REQUEST", createdBy: userId });
      suppressedLeads.add(targetId);
    }
  }
  let created = 0;
  await inChunks(suppressions, async (chunk) => {
    created += (await tx.suppression.createMany({ data: chunk, skipDuplicates: true })).count;
  });
  result.suppressionsRestored = created;
  if (suppressedLeads.size > 0) {
    await tx.followUp.updateMany({
      where: { organizationId, leadId: { in: [...suppressedLeads] }, status: "PENDING" },
      data: { status: "CANCELED", cancelReason: "SUPPRESSED", closedAt: new Date() },
    });
  }
}

/**
 * Restaura um backup (E17; ADR-014) numa transação única com o usuário que pediu: ou entra tudo, ou nada.
 * O cancelamento só vale antes de começar a gravar.
 */
export async function runBackupRestoreJob(
  job: ClaimedJob,
  deps: SearchJobDeps & { readonly suppressionKey: string },
): Promise<SearchJobOutcome> {
  const { prisma, worker, lockSeconds } = deps;
  const payload = backupRestorePayloadSchema.safeParse(job.payload);
  const input = backupDataSchema.safeParse(job.input);
  if (!payload.success || !input.success) {
    await completeJob(prisma, job.id, worker, "FAILED", null, [{ scope: "job", message: "Dados da restauração inválidos" }]);
    return "FAILED";
  }
  const total = input.data.leads.length;
  const first = await heartbeat(prisma, job.id, worker, lockSeconds, { total, processed: 0 });
  if (first === null) return "LOST_LOCK";
  if (first.cancelRequested) {
    await completeJob(prisma, job.id, worker, "CANCELED", null, []);
    return "CANCELED";
  }

  // Mantém o lock enquanto a transação roda.
  let lostLock = false;
  const timer = setInterval(
    () => {
      heartbeat(prisma, job.id, worker, lockSeconds, { total, processed: 0 })
        .then((beat) => {
          if (beat === null) lostLock = true;
        })
        .catch(() => undefined);
    },
    Math.max(5_000, Math.floor((lockSeconds * 1000) / 3)),
  );

  const result = emptyResult();
  try {
    await withUserContext(
      prisma,
      job.createdBy,
      async (tx) => {
        const membership = await tx.membership.findUnique({
          where: { organizationId_userId: { organizationId: job.organizationId, userId: job.createdBy } },
          select: { role: true },
        });
        if (!membership || !canManageBackups(membership.role)) throw new RestoreForbiddenError();
        const ctx: RestoreContext = {
          tx,
          organizationId: job.organizationId,
          userId: job.createdBy,
          jobId: job.id,
          payload: payload.data,
          mode: payload.data.conflictMode,
          suppressionKey: deps.suppressionKey,
          result,
        };
        const state = await loadRestoreState(tx, job.organizationId);
        await restoreProfiles(ctx, input.data, state.profiles);
        await restoreJobs(ctx, input.data, state.restoredJobIds);
        await restoreLeads(ctx, input.data, state);
      },
      { timeoutMs: RESTORE_TRANSACTION_TIMEOUT_MS },
    );
  } catch (err) {
    clearInterval(timer);
    const message =
      err instanceof RestoreForbiddenError
        ? "Quem pediu a restauração não é mais proprietário ou administrador deste workspace"
        : "Não foi possível restaurar; nada foi gravado";
    deps.log?.(`[worker] restauração ${job.id}: falha (${err instanceof Error ? err.name : typeof err})`);
    await completeJob(prisma, job.id, worker, "FAILED", null, [{ scope: "restauração", message }]);
    return "FAILED";
  }
  clearInterval(timer);
  if (lostLock) return "LOST_LOCK";
  await heartbeat(prisma, job.id, worker, lockSeconds, { total, processed: total });
  await completeJob(prisma, job.id, worker, "SUCCEEDED", result, []);
  return "SUCCEEDED";
}

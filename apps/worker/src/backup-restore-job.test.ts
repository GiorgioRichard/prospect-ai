/** Restauração de backup no worker (E17) com PostgreSQL real: transação única, deduplicação e modos de conflito. */
import { createHash, randomUUID } from "node:crypto";
import type { BackupData, BackupLead, BackupRestorePayload } from "@prospect-ai/contracts";
import { countBackup } from "@prospect-ai/contracts";
import { createPrismaClient, type PrismaClient } from "@prospect-ai/db";
import { loadTestDatabaseEnv, resetTestDatabase } from "@prospect-ai/db/testing";
import { NICHE_CODES, SERVICE_CODES, leadContactHashes, type BackupConflictMode } from "@prospect-ai/domain";
import type { BusinessProvider } from "@prospect-ai/providers";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { processNextJob } from "./worker.js";

const CAMPINAS = 3509502;
const KEY = "test-suppression-key-0123456789abcdef";
const env = loadTestDatabaseEnv();
const owner = new pg.Client({ connectionString: env.ownerUrl });
let prisma: PrismaClient;
let orgId: string;
let userId: string;

const noProvider: BusinessProvider = { search: () => Promise.reject(new Error("não deve consultar provedor")) };
const noFetch = () => Promise.reject(new Error("sem rede nos testes"));
const deps = () => ({
  prisma,
  provider: noProvider,
  pollMs: 50,
  lockSeconds: 60,
  retryBaseSeconds: 60,
  workerId: "w-backup",
  suppressionKey: KEY,
  auditFetcher: noFetch,
});

function lead(fields: Partial<BackupLead> & { name: string }): BackupLead {
  return {
    id: randomUUID(),
    niche: null,
    municipalityId: CAMPINAS,
    website: null,
    domain: null,
    phone: null,
    email: null,
    street: null,
    houseNumber: null,
    district: null,
    postcode: null,
    latitude: null,
    longitude: null,
    cnpj: null,
    stage: "NEW",
    createdAt: "2026-10-01T12:00:00.000Z",
    sources: [],
    events: [],
    optOut: [],
    ...fields,
  };
}

const originalAuthor = randomUUID();
function sampleData(): BackupData {
  return {
    profiles: [
      {
        name: "Clínicas",
        services: [SERVICE_CODES[0]],
        niches: [NICHE_CODES[0]],
        municipalityIds: [CAMPINAS],
        createdAt: "2026-10-01T12:00:00.000Z",
      },
    ],
    jobs: [
      {
        id: randomUUID(),
        type: "OSM_SEARCH",
        status: "SUCCEEDED",
        payload: { municipalityIds: [CAMPINAS], niches: [NICHE_CODES[0]], limit: 200 },
        result: { created: 2, updated: 0, merged: 0, duplicateCandidates: 0, skipped: 0, coverage: [] },
        errors: [],
        createdAt: "2026-10-01T12:00:00.000Z",
        startedAt: "2026-10-01T12:00:01.000Z",
        finishedAt: "2026-10-01T12:01:00.000Z",
      },
    ],
    leads: [
      lead({
        name: "Clínica Sorriso",
        cnpj: "11222333000181",
        phone: "+551932345678",
        email: "contato@sorriso.com.br",
        stage: "CONTACTED",
        sources: [{ provider: "OSM", externalId: "node/1", license: "ODbL-1.0", attributes: { amenity: "dentist" }, observedAt: "2026-10-01T12:00:00.000Z" }],
        events: [
          { type: "NOTE", actorId: originalAuthor, createdAt: "2026-10-02T10:00:00.000Z", text: "Prefere à tarde" },
          { type: "STAGE_CHANGED", actorId: originalAuthor, createdAt: "2026-10-03T10:00:00.000Z", from: "NEW", to: "CONTACTED", lostReason: null, note: null },
        ],
        optOut: ["EMAIL"],
      }),
      lead({ name: "Padaria Central", sources: [{ provider: "OSM", externalId: "node/2", license: "ODbL-1.0", attributes: null, observedAt: "2026-10-01T12:00:00.000Z" }] }),
    ],
  };
}

async function enqueueRestore(data: BackupData, mode: BackupConflictMode, createdBy = userId): Promise<string> {
  const id = randomUUID();
  const payload: BackupRestorePayload = {
    fileName: "backup.json",
    fileHash: createHash("sha256").update(id).digest("hex"),
    sourceWorkspaceName: "Agência A",
    exportedAt: "2026-11-30T12:00:00.000Z",
    schemaVersion: 1,
    conflictMode: mode,
    counts: countBackup(data),
    requestedBy: createdBy,
    requestedAt: new Date().toISOString(),
  };
  await owner.query(
    `INSERT INTO "Job" (id, "organizationId", type, "idempotencyKey", "payloadHash", payload, input, "createdBy")
     VALUES ($1, $2, 'BACKUP_RESTORE', $3, $4, $5, $6, $7)`,
    [id, orgId, `rst-${id}`, payload.fileHash, payload, JSON.stringify(data), createdBy],
  );
  return id;
}

const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await owner.query(sql, params)).rows as T[];
const jobRow = async (id: string) => (await q<{ status: string; result: Record<string, number> | null; errors: unknown }>(`SELECT status, result, errors FROM "Job" WHERE id = $1`, [id]))[0];
const count = async (table: string) =>
  (await q<{ n: number }>(`SELECT count(*)::int AS n FROM "${table}" WHERE "organizationId" = $1`, [orgId]))[0]?.n ?? 0;

beforeAll(async () => {
  prisma = createPrismaClient(env.appUrl);
  await owner.connect();
});

beforeEach(async () => {
  await resetTestDatabase(env.ownerUrl);
  orgId = randomUUID();
  userId = randomUUID();
  await owner.query(`INSERT INTO "Organization" (id, name) VALUES ($1, 'Agência B')`, [orgId]);
  await owner.query(`INSERT INTO "Membership" ("organizationId", "userId", role) VALUES ($1, $2, 'ADMIN')`, [orgId, userId]);
});

afterAll(async () => {
  await prisma.$disconnect();
  await owner.end();
});

describe("restauração de backup no worker", () => {
  it("cria perfis, histórico de buscas, leads, eventos e supressão; repetir não duplica nada", async () => {
    const data = sampleData();
    const jobId = await enqueueRestore(data, "KEEP");
    expect(await processNextJob(deps())).toBe("SUCCEEDED");
    const job = await jobRow(jobId);
    expect(job?.status).toBe("SUCCEEDED");
    expect(job?.result).toMatchObject({ profilesCreated: 1, jobsRestored: 1, leadsCreated: 2, eventsRestored: 2, suppressionsRestored: 1 });

    // Texto no SQL: o driver pg leria timestamp sem fuso como hora local.
    const [sorriso] = await q<{ id: string; stage: string; createdAt: string }>(
      `SELECT id, stage, "createdAt"::text AS "createdAt" FROM "Lead" WHERE name = 'Clínica Sorriso'`,
    );
    expect(sorriso?.stage).toBe("CONTACTED");
    expect(sorriso?.createdAt).toBe("2026-10-01 12:00:00");
    const events = await q<{ type: string; actorId: string; payload: Record<string, unknown>; createdAt: string }>(
      `SELECT type, "actorId", payload, "createdAt"::text AS "createdAt" FROM "LeadEvent" WHERE "leadId" = $1 ORDER BY "createdAt"`,
      [sorriso?.id],
    );
    expect(events.map((e) => e.type)).toEqual(["NOTE", "STAGE_CHANGED", "BACKUP_RESTORED"]);
    // Autor do registro é quem restaurou; o original fica no payload, com a data original.
    expect(events.every((e) => e.actorId === userId)).toBe(true);
    expect(events[0]?.payload).toMatchObject({ text: "Prefere à tarde", restored: { originalActorId: originalAuthor, jobId } });
    expect(events[0]?.createdAt).toBe("2026-10-02 10:00:00");

    const [emailHash] = leadContactHashes(KEY, { email: "contato@sorriso.com.br", phone: null });
    expect(await q(`SELECT 1 FROM "Suppression" WHERE "organizationId" = $1 AND channel = 'EMAIL' AND "contactHash" = $2`, [orgId, emailHash?.hash])).toHaveLength(1);
    expect(await q(`SELECT 1 FROM "Suppression" WHERE "organizationId" = $1 AND channel = 'PHONE'`, [orgId])).toHaveLength(0);
    expect(await q(`SELECT "idempotencyKey", status FROM "Job" WHERE type = 'OSM_SEARCH' AND "organizationId" = $1`, [orgId])).toEqual([
      { idempotencyKey: `restore-${data.jobs[0]?.id}`, status: "SUCCEEDED" },
    ]);
    expect(await q(`SELECT provider, license FROM "LeadSource" WHERE "externalId" = 'node/1'`)).toEqual([{ provider: "OSM", license: "ODbL-1.0" }]);

    const second = await enqueueRestore(data, "FILL");
    expect(await processNextJob(deps())).toBe("SUCCEEDED");
    expect((await jobRow(second))?.result).toMatchObject({ profilesSkipped: 1, jobsSkipped: 1, leadsCreated: 0, leadsSkipped: 2, eventsRestored: 0 });
    expect(await count("Lead")).toBe(2);
    expect(await count("CommercialProfile")).toBe(1);
    expect(await count("LeadEvent")).toBe(4); // nota, etapa e 2 marcadores BACKUP_RESTORED
  });

  it("FILL só completa vazios; REPLACE troca campos e etapa com evento; KEEP não toca", async () => {
    const existing = randomUUID();
    await owner.query(
      `INSERT INTO "Lead" (id, "organizationId", name, "nameNormalized", cnpj, phone, stage, "municipalityId")
       VALUES ($1, $2, 'Sorriso Odonto', 'sorriso odonto', '11222333000181', '+551900000000', 'NEW', $3)`,
      [existing, orgId, CAMPINAS],
    );
    const data = { ...sampleData(), leads: sampleData().leads.slice(0, 1) };

    await enqueueRestore(data, "KEEP");
    await processNextJob(deps());
    expect((await q(`SELECT email, phone, stage FROM "Lead" WHERE id = $1`, [existing]))[0]).toEqual({ email: null, phone: "+551900000000", stage: "NEW" });

    const fill = await enqueueRestore(data, "FILL");
    await processNextJob(deps());
    expect((await jobRow(fill))?.result).toMatchObject({ leadsUpdated: 1, eventsRestored: 2 });
    expect((await q(`SELECT name, email, phone, stage FROM "Lead" WHERE id = $1`, [existing]))[0]).toEqual({
      name: "Sorriso Odonto",
      email: "contato@sorriso.com.br",
      phone: "+551900000000",
      stage: "NEW",
    });

    const replace = await enqueueRestore(data, "REPLACE");
    await processNextJob(deps());
    expect((await jobRow(replace))?.result).toMatchObject({ leadsUpdated: 1, eventsRestored: 0 });
    expect((await q(`SELECT phone, stage, version FROM "Lead" WHERE id = $1`, [existing]))[0]).toEqual({ phone: "+551932345678", stage: "CONTACTED", version: 1 });
    const stageEvents = await q<{ payload: { note: string } }>(
      `SELECT payload FROM "LeadEvent" WHERE "leadId" = $1 AND type = 'STAGE_CHANGED' AND payload->>'note' = 'Restaurado do backup'`,
      [existing],
    );
    expect(stageEvents).toHaveLength(1);
    expect(await count("Lead")).toBe(1);
  });

  it("mesmo nome e cidade sem outro vínculo vira candidata a duplicata", async () => {
    await owner.query(
      `INSERT INTO "Lead" (id, "organizationId", name, "nameNormalized", "municipalityId") VALUES ($1, $2, 'Padaria Central', 'padaria central', $3)`,
      [randomUUID(), orgId, CAMPINAS],
    );
    const jobId = await enqueueRestore({ profiles: [], jobs: [], leads: [lead({ name: "Padaria Central" })] }, "KEEP");
    await processNextJob(deps());
    expect((await jobRow(jobId))?.result).toMatchObject({ leadsCreated: 1, possibleDuplicates: 1 });
    expect(await count("LeadDuplicateCandidate")).toBe(1);
  });

  it("transação única: uma falha no meio desfaz tudo e o job termina FAILED", async () => {
    const data = sampleData();
    // Cidade inexistente no último lead: a chave estrangeira falha depois de perfis e jobs já gravados na transação.
    data.leads.push(lead({ name: "Cidade Fantasma", municipalityId: 9999999 }));
    const jobId = await enqueueRestore(data, "KEEP");
    expect(await processNextJob(deps())).toBe("FAILED");
    const job = await jobRow(jobId);
    expect(job?.status).toBe("FAILED");
    expect(JSON.stringify(job?.errors)).toContain("nada foi gravado");
    expect(await count("CommercialProfile")).toBe(0);
    expect(await count("Lead")).toBe(0);
    expect(await count("Suppression")).toBe(0);
    expect(await q(`SELECT 1 FROM "Job" WHERE "organizationId" = $1 AND type = 'OSM_SEARCH'`, [orgId])).toHaveLength(0);
  });

  it("falha fechada se quem pediu deixou de ser OWNER/ADMIN", async () => {
    const jobId = await enqueueRestore(sampleData(), "KEEP");
    await owner.query(`UPDATE "Membership" SET role = 'MEMBER' WHERE "userId" = $1`, [userId]);
    expect(await processNextJob(deps())).toBe("FAILED");
    expect(JSON.stringify((await jobRow(jobId))?.errors)).toContain("não é mais proprietário");
    expect(await count("Lead")).toBe(0);
  });
});

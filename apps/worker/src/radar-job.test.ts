/** Radar semanal (E07) com PostgreSQL real. */
import { randomUUID } from "node:crypto";
import { createPrismaClient, type PrismaClient } from "@prospect-ai/db";
import { loadTestDatabaseEnv, resetTestDatabase } from "@prospect-ai/db/testing";
import { computeServiceScore, suppressionHash, type ScoreFactors } from "@prospect-ai/domain";
import type { BusinessProvider } from "@prospect-ai/providers";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { enqueueWeeklyRadars } from "./radar-job.js";
import { processNextJob } from "./worker.js";

const env = loadTestDatabaseEnv();
const owner = new pg.Client({ connectionString: env.ownerUrl });
let prisma: PrismaClient;
let orgId: string;
let userId: string;
let profileId: string;
const SP = 3550308;
const OTHER_CITY = 3509502;
const WEEK = "2026-11-23";

const noProvider: BusinessProvider = { search: () => Promise.reject(new Error("sem busca")) };
const deps = () => ({
  prisma,
  provider: noProvider,
  pollMs: 50,
  lockSeconds: 60,
  retryBaseSeconds: 60,
  workerId: "w-radar",
  suppressionKey: "test-suppression-key-0123456789abcdef",
  auditFetcher: () => Promise.reject(new Error("sem rede")),
});

async function lead(name: string, fields: { niche?: string; city?: number; website?: string | null; phone?: string | null }) {
  const id = randomUUID();
  await owner.query(
    `INSERT INTO "Lead" (id, "organizationId", name, "nameNormalized", niche, "municipalityId", website, phone)
     VALUES ($1, $2, $3, lower($3), $4, $5, $6, $7)`,
    [id, orgId, name, fields.niche ?? "DENTISTRY", fields.city ?? SP, fields.website ?? null, fields.phone ?? null],
  );
  return id;
}

async function evidence(leadId: string, signal: string, value: object, status = "HUMAN_VERIFIED", expiresIn = "20 days") {
  const id = randomUUID();
  await owner.query(
    `INSERT INTO "Evidence" (id, "organizationId", "leadId", "signalCode", "observedValue", status, "methodologyVersion", "observedAt", "expiresAt")
     VALUES ($1, $2, $3, $4, $5, $6, 'audit-http-v1', now() - interval '10 days', now() + $7::interval)`,
    [id, orgId, leadId, signal, value, status, expiresIn],
  );
  return id;
}

async function enqueueRadar() {
  const jobId = randomUUID();
  const runId = randomUUID();
  await owner.query(
    `INSERT INTO "Job" (id, "organizationId", type, "idempotencyKey", "payloadHash", payload, "createdBy")
     VALUES ($1, $2, 'RADAR', $3, repeat('0', 64), $4, $5)`,
    [jobId, orgId, randomUUID(), { profileId, weekStart: WEEK }, userId],
  );
  await owner.query(
    `INSERT INTO "RadarRun" (id, "organizationId", "profileId", "weekStart", trigger, "jobId", "methodologyVersion", "createdBy")
     VALUES ($1, $2, $3, $4, 'MANUAL', $5, 'score-v1-proposed', $6)`,
    [runId, orgId, profileId, WEEK, jobId, userId],
  );
  return { jobId, runId };
}

beforeAll(async () => {
  prisma = createPrismaClient(env.appUrl);
  await owner.connect();
});

beforeEach(async () => {
  await resetTestDatabase(env.ownerUrl);
  orgId = randomUUID();
  userId = randomUUID();
  profileId = randomUUID();
  await owner.query(`INSERT INTO "Organization" (id, name) VALUES ($1, 'Agência')`, [orgId]);
  await owner.query(`INSERT INTO "Membership" ("organizationId", "userId", role) VALUES ($1, $2, 'MEMBER')`, [orgId, userId]);
  await owner.query(
    `INSERT INTO "CommercialProfile" (id, "organizationId", name, services, niches, "createdBy", "updatedBy", version)
     VALUES ($1, $2, 'Dentistas SP', '{WEBSITE,SEO,BRANDING}', '{DENTISTRY}', $3, $3, 2)`,
    [profileId, orgId, userId],
  );
  await owner.query(`INSERT INTO "ProfileRegion" ("organizationId", "profileId", "municipalityId") VALUES ($1, $2, $3)`, [orgId, profileId, SP]);
});

afterAll(async () => {
  await prisma.$disconnect();
  await owner.end();
});

describe("job RADAR", () => {
  it("snapshot ordenado, reproduzível, só com leads do perfil e só evidências válidas", async () => {
    const forte = await lead("Forte", { website: "forte.com.br", phone: "+5511900000000" });
    const used = [
      await evidence(forte, "SEO_TITLE", { present: false }),
      await evidence(forte, "SEO_META_DESCRIPTION", { present: false }),
      await evidence(forte, "SEO_CANONICAL", { present: false }),
    ];
    const rejected = await evidence(forte, "SEO_NOINDEX", { noindex: true }, "REJECTED");
    const expired = await evidence(forte, "SEO_ROBOTS_BLOCKS_ALL", { blocked: true }, "HUMAN_VERIFIED", "-1 day");
    const pending = await evidence(forte, "HTTPS_VALID", { valid: false }, "DETECTED");
    const fraco = await lead("Fraco", { website: "fraco.com.br" });
    await lead("Outra cidade", { city: OTHER_CITY, website: "x.com.br" });
    await lead("Outro nicho", { niche: "LAW", website: "y.com.br" });

    const { jobId, runId } = await enqueueRadar();
    expect(await processNextJob(deps())).toBe("SUCCEEDED");

    const job = (await owner.query(`SELECT status, result FROM "Job" WHERE id = $1`, [jobId])).rows[0];
    expect(job).toEqual({ status: "SUCCEEDED", result: { runId, candidates: 2, items: 2 } });

    const run = (await owner.query(`SELECT "itemCount", candidates, "completedAt", "profileSnapshot" FROM "RadarRun" WHERE id = $1`, [runId])).rows[0];
    expect(run.completedAt).not.toBeNull();
    expect(run.profileSnapshot).toMatchObject({ version: 2, services: ["WEBSITE", "SEO", "BRANDING"], niches: ["DENTISTRY"], municipalityIds: [SP] });

    const items = (
      await owner.query(`SELECT "leadId", rank, service, points, "scoreClass", factors, "evidenceIds", action, services FROM "RadarItem" WHERE "runId" = $1 ORDER BY rank`, [runId])
    ).rows;
    expect(items.map((i) => [i.leadId, i.rank])).toEqual([
      [forte, 1],
      [fraco, 2],
    ]);
    const top = items[0];
    expect(top.service).toBe("SEO");
    expect([...top.evidenceIds].sort()).toEqual([...used].sort());
    for (const id of [rejected, expired, pending]) expect(top.evidenceIds).not.toContain(id);
    // Reproduzível: recalcular a partir dos fatores do snapshot dá o mesmo resultado.
    const again = computeServiceScore(top.factors as ScoreFactors);
    expect([again.points, again.scoreClass]).toEqual([top.points, top.scoreClass]);
    expect(top.factors.commercialCapacity).toBeNull();
    expect(top.services.map((s: { service: string }) => s.service)).toEqual(expect.arrayContaining(["WEBSITE", "SEO", "BRANDING"]));
    expect(items[1].action).toBe("AUDIT_SITE");
  });

  it("execução já concluída não é recalculada", async () => {
    await lead("A", { website: "a.com.br" });
    const { runId } = await enqueueRadar();
    await processNextJob(deps());
    await owner.query(`UPDATE "Job" SET status = 'QUEUED', "finishedAt" = NULL WHERE type = 'RADAR'`);
    expect(await processNextJob(deps())).toBe("SUCCEEDED");
    expect((await owner.query(`SELECT count(*)::int AS n FROM "RadarItem" WHERE "runId" = $1`, [runId])).rows[0].n).toBe(1);
  });

  it("agendamento semanal cria a execução da semana e o worker a processa", async () => {
    await lead("A", { website: "a.com.br" });
    const monday7am = new Date("2026-11-23T10:00:00Z");
    expect(await enqueueWeeklyRadars(prisma, new Date("2026-11-23T08:00:00Z"))).toBe(0); // segunda 05:00
    expect(await enqueueWeeklyRadars(prisma, monday7am)).toBe(1);
    expect(await enqueueWeeklyRadars(prisma, monday7am)).toBe(0);
    expect(await processNextJob(deps())).toBe("SUCCEEDED");
    const run = (await owner.query(`SELECT trigger, "weekStart"::text AS week, "itemCount" FROM "RadarRun"`)).rows[0];
    expect(run).toEqual({ trigger: "SCHEDULED", week: WEEK, itemCount: 1 });
  });
  it("contato com opt-out não entra em radar novo (RF10)", async () => {
    await lead("Liberado", { website: "a.com.br", phone: "+5511900000001" });
    const bloqueado = await lead("Bloqueado", { website: "b.com.br", phone: "+5511900000002" });
    const hash = suppressionHash("test-suppression-key-0123456789abcdef", "PHONE", "+5511900000002");
    await owner.query(
      `INSERT INTO "Suppression" ("organizationId", channel, "contactHash", reason, "createdBy") VALUES ($1, 'PHONE', $2, 'OPT_OUT_REQUEST', $3)`,
      [orgId, hash, userId],
    );
    const { runId } = await enqueueRadar();
    expect(await processNextJob(deps())).toBe("SUCCEEDED");
    const items = (await owner.query(`SELECT "leadId" FROM "RadarItem" WHERE "runId" = $1`, [runId])).rows.map((r) => r.leadId);
    expect(items).toHaveLength(1);
    expect(items).not.toContain(bloqueado);
    const snapshot = (await owner.query(`SELECT "profileSnapshot" FROM "RadarRun" WHERE id = $1`, [runId])).rows[0].profileSnapshot;
    expect(snapshot.excludedSuppressed).toBe(1);
  });
});

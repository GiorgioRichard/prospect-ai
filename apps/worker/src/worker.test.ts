/**
 * Integração do worker com PostgreSQL real (fila do ADR-007, RLS do ADR-006) e provedor falso.
 */
import { createHash, randomUUID } from "node:crypto";
import { jobSchema, type CreateSearchJobBody } from "@prospect-ai/contracts";
import { createPrismaClient, withUserContext, type PrismaClient } from "@prospect-ai/db";
import { loadTestDatabaseEnv, resetTestDatabase } from "@prospect-ai/db/testing";
import type { NicheCode } from "@prospect-ai/domain";
import { ProviderError, toBusinessCandidate, type BusinessCandidate, type BusinessProvider } from "@prospect-ai/providers";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { claimJob } from "./queue.js";
const noFetch = () => Promise.reject(new Error("sem rede nos testes"));
import { processNextJob, type WorkerDeps } from "./worker.js";

const CAMPINAS = 3509502;
const SAO_PAULO = 3550308;

const env = loadTestDatabaseEnv();
const owner = new pg.Client({ connectionString: env.ownerUrl });
let prisma: PrismaClient;
let orgId: string;
let userId: string;

type Responses = Map<string, BusinessCandidate[] | Error>;

function fakeProvider(responses: Responses): BusinessProvider & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async search({ municipalityId, niche, limit }) {
      const key = `${municipalityId}/${niche}`;
      calls.push(key);
      const value = responses.get(key) ?? [];
      if (value instanceof Error) throw value;
      return value.slice(0, limit);
    },
  };
}

let osmId = 1000;
function business(niche: NicheCode, municipalityId: number, tags: Record<string, string>): BusinessCandidate {
  const candidate = toBusinessCandidate({ type: "node", id: ++osmId, lat: -22.9, lon: -47.0, tags }, niche, municipalityId);
  if (!candidate) throw new Error("fixture inválida");
  return candidate;
}

async function enqueue(body: CreateSearchJobBody, options: { maxAttempts?: number } = {}): Promise<string> {
  const id = randomUUID();
  await owner.query(
    `INSERT INTO "Job" (id, "organizationId", type, "idempotencyKey", "payloadHash", payload, "createdBy", "maxAttempts")
     VALUES ($1, $2, 'OSM_SEARCH', $3, $4, $5, $6, $7)`,
    [id, orgId, randomUUID(), createHash("sha256").update(JSON.stringify(body)).digest("hex"), body, userId, options.maxAttempts ?? 3],
  );
  return id;
}

async function getJob(id: string) {
  const row = await withUserContext(prisma, userId, (tx) => tx.job.findUniqueOrThrow({ where: { id } }));
  return {
    ...jobSchema.parse({
      ...row,
      createdAt: row.createdAt.toISOString(),
      startedAt: row.startedAt?.toISOString() ?? null,
      finishedAt: row.finishedAt?.toISOString() ?? null,
    }),
    runAfter: row.runAfter,
  };
}

const leadCount = () => withUserContext(prisma, userId, (tx) => tx.lead.count());

function deps(provider: BusinessProvider): WorkerDeps & { workerId: string } {
  return { prisma, provider, pollMs: 50, lockSeconds: 60, retryBaseSeconds: 60, workerId: "worker-teste", suppressionKey: "test-suppression-key-0123456789abcdef", auditFetcher: noFetch };
}

beforeAll(async () => {
  prisma = createPrismaClient(env.appUrl);
  await owner.connect();
});

beforeEach(async () => {
  await resetTestDatabase(env.ownerUrl);
  orgId = randomUUID();
  userId = randomUUID();
  await owner.query(`INSERT INTO "Organization" (id, name) VALUES ($1, 'Agência')`, [orgId]);
  await owner.query(`INSERT INTO "Membership" ("organizationId", "userId", role) VALUES ($1, $2, 'MEMBER')`, [orgId, userId]);
});

afterAll(async () => {
  await prisma.$disconnect();
  await owner.end();
});

describe("worker de busca OSM", () => {
  it("cria leads com fonte, licença e cobertura por cidade e nicho", async () => {
    const provider = fakeProvider(
      new Map([
        [
          `${CAMPINAS}/DENTISTRY`,
          [
            business("DENTISTRY", CAMPINAS, { name: "Sorriso", website: "sorriso.com.br", phone: "19 3234-5678", "addr:street": "Rua A" }),
            business("DENTISTRY", CAMPINAS, { name: "Odonto Centro" }),
          ],
        ],
        [`${SAO_PAULO}/DENTISTRY`, [business("DENTISTRY", SAO_PAULO, { name: "Dente Feliz", phone: "11 3333-4444" })]],
      ]),
    );
    const jobId = await enqueue({ municipalityIds: [CAMPINAS, SAO_PAULO], niches: ["DENTISTRY"], limit: 200 });

    expect(await processNextJob(deps(provider))).toBe("SUCCEEDED");

    const job = await getJob(jobId);
    expect(job.status).toBe("SUCCEEDED");
    expect(job.progress).toEqual({ total: 2, processed: 2 });
    expect(job.result).toMatchObject({ created: 3, updated: 0, merged: 0, duplicateCandidates: 0 });
    expect(job.result && "coverage" in job.result ? job.result.coverage : []).toContainEqual({
      municipalityId: CAMPINAS,
      niche: "DENTISTRY",
      found: 2,
      withWebsite: 1,
      withPhone: 1,
      withAddress: 1,
    });
    const lead = await withUserContext(prisma, userId, (tx) =>
      tx.lead.findFirstOrThrow({ where: { domain: "sorriso.com.br" }, include: { sources: true } }),
    );
    expect(lead).toMatchObject({ phone: "+551932345678", municipalityId: CAMPINAS, niche: "DENTISTRY" });
    expect(lead.sources[0]).toMatchObject({ provider: "OSM", license: "ODbL-1.0", jobId });
  });

  it("repetir a mesma busca não duplica leads", async () => {
    const items = [business("LAW", CAMPINAS, { name: "Advocacia Silva" }), business("LAW", CAMPINAS, { name: "Lima Advogados" })];
    const provider = fakeProvider(new Map([[`${CAMPINAS}/LAW`, items]]));
    const body: CreateSearchJobBody = { municipalityIds: [CAMPINAS], niches: ["LAW"], limit: 200 };

    await enqueue(body);
    await processNextJob(deps(provider));
    const second = await enqueue(body);
    await processNextJob(deps(provider));

    expect(await leadCount()).toBe(2);
    expect((await getJob(second)).result).toMatchObject({ created: 0, updated: 2 });
  });

  it("junta fontes diferentes pelo domínio e registra candidata a duplicata por nome e cidade", async () => {
    const provider = fakeProvider(
      new Map([
        [
          `${CAMPINAS}/DENTISTRY`,
          [
            business("DENTISTRY", CAMPINAS, { name: "Clínica Bem Estar", website: "https://bemestar.com.br" }),
            business("DENTISTRY", CAMPINAS, { name: "Odonto Vila" }),
          ],
        ],
        [
          `${CAMPINAS}/MEDICAL_CLINICS`,
          [
            business("MEDICAL_CLINICS", CAMPINAS, { name: "Bem Estar Saúde", website: "www.bemestar.com.br/contato", phone: "19 3333-2222" }),
            business("MEDICAL_CLINICS", CAMPINAS, { name: "Odonto Vila LTDA" }),
          ],
        ],
      ]),
    );
    const jobId = await enqueue({ municipalityIds: [CAMPINAS], niches: ["DENTISTRY", "MEDICAL_CLINICS"], limit: 200 });
    await processNextJob(deps(provider));

    expect((await getJob(jobId)).result).toMatchObject({ created: 3, merged: 1, duplicateCandidates: 1 });
    const merged = await withUserContext(prisma, userId, (tx) =>
      tx.lead.findFirstOrThrow({ where: { domain: "bemestar.com.br" }, include: { sources: true } }),
    );
    expect(merged.sources).toHaveLength(2);
    expect(merged.phone).toBe("+551933332222"); // campo vazio preenchido pela segunda fonte
    expect(merged.name).toBe("Clínica Bem Estar"); // nome original preservado
    const candidates = await withUserContext(prisma, userId, (tx) => tx.leadDuplicateCandidate.findMany());
    expect(candidates).toEqual([expect.objectContaining({ reason: "NAME_AND_CITY", status: "OPEN" })]);
  });

  it("respeita o limite total de resultados do job", async () => {
    const many = Array.from({ length: 5 }, (_, i) => business("GYMS", CAMPINAS, { name: `Academia ${i}` }));
    const provider = fakeProvider(new Map([[`${CAMPINAS}/GYMS`, many], [`${SAO_PAULO}/GYMS`, many]]));
    const jobId = await enqueue({ municipalityIds: [CAMPINAS, SAO_PAULO], niches: ["GYMS"], limit: 3 });
    await processNextJob(deps(provider));

    expect(await leadCount()).toBe(3);
    expect(provider.calls).toEqual([`${CAMPINAS}/GYMS`]);
    expect((await getJob(jobId)).progress).toEqual({ total: 2, processed: 2 });
  });

  it("erro definitivo numa parte gera job PARTIAL com o erro registrado", async () => {
    const provider = fakeProvider(
      new Map<string, BusinessCandidate[] | Error>([
        [`${CAMPINAS}/LAW`, [business("LAW", CAMPINAS, { name: "Escritório A" })]],
        [`${SAO_PAULO}/LAW`, new ProviderError("Overpass recusou a consulta (400)", false)],
      ]),
    );
    const jobId = await enqueue({ municipalityIds: [CAMPINAS, SAO_PAULO], niches: ["LAW"], limit: 200 });
    expect(await processNextJob(deps(provider))).toBe("PARTIAL");

    const job = await getJob(jobId);
    expect(job.errors).toEqual([{ scope: `${SAO_PAULO}/LAW`, message: "Overpass recusou a consulta (400)" }]);
    expect(await leadCount()).toBe(1);
  });

  it("falha transitória reagenda com backoff e vira FAILED ao esgotar tentativas", async () => {
    const provider = fakeProvider(new Map([[`${CAMPINAS}/LAW`, new ProviderError("Overpass respondeu 429", true)]]));
    const jobId = await enqueue({ municipalityIds: [CAMPINAS], niches: ["LAW"], limit: 10 }, { maxAttempts: 2 });

    expect(await processNextJob(deps(provider))).toBe("RETRY");
    let job = await getJob(jobId);
    expect(job.status).toBe("QUEUED");
    expect(job.attempts).toBe(1);
    expect(job.runAfter.getTime()).toBeGreaterThan(Date.now() + 20_000); // 60s * (0.5..1.5)

    // Antecipa a próxima tentativa para não esperar o backoff no teste.
    await owner.query(`UPDATE "Job" SET "runAfter" = now() WHERE id = $1`, [jobId]);
    expect(await processNextJob(deps(provider))).toBe("FAILED");
    job = await getJob(jobId);
    expect(job.status).toBe("FAILED");
    expect(job.attempts).toBe(2);
    expect(job.errors.length).toBe(2);
  });

  it("cancelamento solicitado interrompe antes da próxima parte", async () => {
    let jobId = "";
    const provider: BusinessProvider = {
      async search({ municipalityId }) {
        // Durante a primeira parte, o usuário pede cancelamento.
        await owner.query(`UPDATE "Job" SET "cancelRequested" = true WHERE id = $1`, [jobId]);
        return [business("BEAUTY", municipalityId, { name: `Salão ${municipalityId}` })];
      },
    };
    jobId = await enqueue({ municipalityIds: [CAMPINAS, SAO_PAULO], niches: ["BEAUTY"], limit: 10 });

    expect(await processNextJob(deps(provider))).toBe("CANCELED");
    expect((await getJob(jobId)).status).toBe("CANCELED");
    expect(await leadCount()).toBe(1);
  });

  it("criador sem acesso ao workspace: gravação falha fechada (RLS) e job vira FAILED", async () => {
    const provider = fakeProvider(new Map([[`${CAMPINAS}/LAW`, [business("LAW", CAMPINAS, { name: "Escritório B" })]]]));
    const jobId = await enqueue({ municipalityIds: [CAMPINAS], niches: ["LAW"], limit: 10 });
    await owner.query(`DELETE FROM "Membership" WHERE "userId" = $1`, [userId]);

    expect(await processNextJob(deps(provider))).toBe("FAILED");
    const status = await owner.query<{ status: string }>(`SELECT status FROM "Job" WHERE id = $1`, [jobId]);
    expect(status.rows[0]?.status).toBe("FAILED");
    expect((await owner.query(`SELECT count(*)::int AS n FROM "Lead"`)).rows[0].n).toBe(0);
  });
});

describe("fila (ADR-007)", () => {
  it("dois workers não pegam o mesmo job", async () => {
    await enqueue({ municipalityIds: [CAMPINAS], niches: ["LAW"], limit: 10 });
    const other = createPrismaClient(env.appUrl);
    try {
      const [a, b] = await Promise.all([claimJob(prisma, "w-a", 60), claimJob(other, "w-b", 60)]);
      expect([a, b].filter(Boolean)).toHaveLength(1);
    } finally {
      await other.$disconnect();
    }
  });

  it("job com lock expirado (worker morto) é retomado por outro worker", async () => {
    const jobId = await enqueue({ municipalityIds: [CAMPINAS], niches: ["LAW"], limit: 10 });
    expect((await claimJob(prisma, "w-morto", 60))?.id).toBe(jobId);
    expect(await claimJob(prisma, "w-novo", 60)).toBeNull();

    await owner.query(`UPDATE "Job" SET "lockedUntil" = now() - interval '1 second' WHERE id = $1`, [jobId]);
    const reclaimed = await claimJob(prisma, "w-novo", 60);
    expect(reclaimed).toMatchObject({ id: jobId, attempts: 2 });
  });

  it("banco impede dois jobs ativos no mesmo workspace", async () => {
    await enqueue({ municipalityIds: [CAMPINAS], niches: ["LAW"], limit: 10 });
    await expect(enqueue({ municipalityIds: [SAO_PAULO], niches: ["LAW"], limit: 10 })).rejects.toMatchObject({
      code: "23505",
    });
  });
});

/** Job de auditoria (E05) com PostgreSQL real e cliente HTTP falso. */
import { createHash, randomUUID } from "node:crypto";
import { createPrismaClient, withUserContext, type PrismaClient } from "@prospect-ai/db";
import { loadTestDatabaseEnv, resetTestDatabase } from "@prospect-ai/db/testing";
import { SafeFetchError, type BusinessProvider, type Fetcher, type SafeFetchResult } from "@prospect-ai/providers";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { expireEvidences } from "./expiry.js";
import { processNextJob } from "./worker.js";

const env = loadTestDatabaseEnv();
const owner = new pg.Client({ connectionString: env.ownerUrl });
let prisma: PrismaClient;
let orgId: string;
let userId: string;

const noProvider: BusinessProvider = { search: () => Promise.reject(new Error("sem busca")) };
const ok = (finalUrl: string, body: string | null, status = 200): SafeFetchResult => ({
  finalUrl,
  status,
  headers: {},
  body,
  truncated: false,
  hops: [],
});

/** Sites falsos: bom.com.br (tudo ok), velho.com.br (sem HTTPS), fora.com.br (inacessível). */
const fetcher: Fetcher = async (url) => {
  const { hostname, protocol, pathname } = new URL(url);
  if (pathname === "/robots.txt") return ok(url, null, 404);
  if (hostname === "bom.com.br") {
    return ok("https://bom.com.br/", '<head><title>Bom</title><meta name="viewport" content="width=device-width"></head>');
  }
  if (hostname === "velho.com.br") {
    if (protocol === "https:") throw new SafeFetchError("network", "Falha de conexão", "ECONNREFUSED");
    return ok("http://velho.com.br/", "<head><title>Velho</title></head>");
  }
  throw new SafeFetchError("timeout", "Tempo esgotado");
};

const deps = (f: Fetcher = fetcher) => ({
  prisma,
  provider: noProvider,
  pollMs: 50,
  lockSeconds: 60,
  retryBaseSeconds: 60,
  workerId: "w-audit",
  suppressionKey: "test-suppression-key-0123456789abcdef",
  auditFetcher: f,
  auditDelayMs: 0,
});

async function lead(name: string, website: string | null) {
  const id = randomUUID();
  await owner.query(`INSERT INTO "Lead" (id, "organizationId", name, "nameNormalized", website) VALUES ($1, $2, $3, lower($3), $4)`, [
    id,
    orgId,
    name,
    website,
  ]);
  return id;
}

async function enqueueAudit(leadIds: string[]) {
  const id = randomUUID();
  await owner.query(
    `INSERT INTO "Job" (id, "organizationId", type, "idempotencyKey", "payloadHash", payload, "createdBy")
     VALUES ($1, $2, 'AUDIT', $3, $4, $5, $6)`,
    [id, orgId, randomUUID(), createHash("sha256").update(id).digest("hex"), { leadIds }, userId],
  );
  return id;
}

const evidences = (leadId: string) =>
  withUserContext(prisma, userId, (tx) => tx.evidence.findMany({ where: { leadId }, orderBy: { signalCode: "asc" } }));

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

describe("job de auditoria", () => {
  it("grava evidências com método, validade de 30 dias e job; contabiliza resultado", async () => {
    const bom = await lead("Bom", "https://bom.com.br");
    const velho = await lead("Velho", "velho.com.br");
    const fora = await lead("Fora", "fora.com.br");
    const semSite = await lead("Sem site", null);
    const jobId = await enqueueAudit([bom, velho, fora, semSite]);

    expect(await processNextJob(deps())).toBe("SUCCEEDED");
    const job = (await owner.query(`SELECT status, result, progress FROM "Job" WHERE id = $1`, [jobId])).rows[0];
    expect(job).toMatchObject({
      status: "SUCCEEDED",
      progress: { total: 4, processed: 4 },
      result: { audited: 2, inconclusive: 1, skippedNoWebsite: 1, conflicts: 0 },
    });

    const bomEv = await evidences(bom);
    const https = bomEv.find((e) => e.signalCode === "HTTPS_VALID");
    expect(https).toMatchObject({ status: "DETECTED", methodologyVersion: "audit-http-v1", jobId, observedValue: { valid: true } });
    const ttlDays = ((https?.expiresAt?.getTime() ?? 0) - (https?.observedAt.getTime() ?? 0)) / 86_400_000;
    expect(Math.round(ttlDays)).toBe(30);

    const velhoHttps = (await evidences(velho)).find((e) => e.signalCode === "HTTPS_VALID");
    expect(velhoHttps).toMatchObject({ status: "DETECTED", observedValue: { valid: false, code: "ECONNREFUSED" } });

    const foraEv = await evidences(fora);
    expect(foraEv.every((e) => e.status === "INCONCLUSIVE")).toBe(true);
    expect(foraEv.map((e) => e.signalCode)).not.toContain("MOBILE_VIEWPORT");
    expect(await evidences(semSite)).toEqual([]);
  });

  it("auditar de novo cria evidências novas e preserva o histórico", async () => {
    const bom = await lead("Bom", "bom.com.br");
    await enqueueAudit([bom]);
    await processNextJob(deps());
    await enqueueAudit([bom]);
    await processNextJob(deps());
    const https = (await evidences(bom)).filter((e) => e.signalCode === "HTTPS_VALID");
    expect(https).toHaveLength(2);
  });

  it("lead de outro workspace no payload é ignorado (RLS) sem gravar nada nele", async () => {
    const otherOrg = randomUUID();
    await owner.query(`INSERT INTO "Organization" (id, name) VALUES ($1, 'Outra')`, [otherOrg]);
    const foreign = randomUUID();
    await owner.query(
      `INSERT INTO "Lead" (id, "organizationId", name, "nameNormalized", website) VALUES ($1, $2, 'Alheio', 'alheio', 'bom.com.br')`,
      [foreign, otherOrg],
    );
    const jobId = await enqueueAudit([foreign]);
    expect(await processNextJob(deps())).toBe("SUCCEEDED");
    expect((await owner.query(`SELECT count(*)::int AS n FROM "Evidence"`)).rows[0].n).toBe(0);
    expect((await owner.query(`SELECT result FROM "Job" WHERE id = $1`, [jobId])).rows[0].result).toMatchObject({
      skippedNoWebsite: 1,
    });
  });

  it("cancelamento interrompe entre um site e outro", async () => {
    const a = await lead("A", "bom.com.br");
    const b = await lead("B", "bom.com.br");
    let jobId = "";
    const cancelling: Fetcher = async (url) => {
      await owner.query(`UPDATE "Job" SET "cancelRequested" = true WHERE id = $1`, [jobId]);
      return fetcher(url);
    };
    jobId = await enqueueAudit([a, b]);
    expect(await processNextJob(deps(cancelling))).toBe("CANCELED");
    expect((await evidences(b)).length).toBe(0);
  });
  it("evidência que contradiz uma verificada vai para revisão e registra o conflito", async () => {
    const velho = await lead("Velho", "velho.com.br");
    // Verificada antes: HTTPS válido. A nova auditoria vê o contrário.
    const verified = randomUUID();
    await owner.query(
      `INSERT INTO "Evidence" (id, "organizationId", "leadId", "signalCode", "observedValue", status, "methodologyVersion", "observedAt", "expiresAt")
       VALUES ($1, $2, $3, 'HTTPS_VALID', '{"valid": true}', 'HUMAN_VERIFIED', 'audit-http-v1', now() - interval '1 day', now() + interval '29 days')`,
      [verified, orgId, velho],
    );
    const jobId = await enqueueAudit([velho]);
    expect(await processNextJob(deps())).toBe("SUCCEEDED");

    const latest = (await evidences(velho)).filter((e) => e.signalCode === "HTTPS_VALID" && e.id !== verified);
    expect(latest).toHaveLength(1);
    expect(latest[0]?.status).toBe("PENDING_REVIEW");
    const reviews = (await owner.query(`SELECT reason, "fromStatus", "toStatus", note FROM "EvidenceReview" WHERE "evidenceId" = $1`, [latest[0]?.id]))
      .rows;
    expect(reviews).toMatchObject([{ reason: "CONFLICT", fromStatus: "DETECTED", toStatus: "PENDING_REVIEW" }]);
    expect(String(reviews[0]?.note)).toContain(verified);
    // Sinais sem verificação anterior seguem como DETECTED.
    expect((await evidences(velho)).find((e) => e.signalCode === "SEO_TITLE")?.status).toBe("DETECTED");
    expect((await owner.query(`SELECT result FROM "Job" WHERE id = $1`, [jobId])).rows[0].result).toMatchObject({ conflicts: 1 });
  });

  it("varredura de expiração marca vencidas como EXPIRED", async () => {
    const bom = await lead("Bom", "bom.com.br");
    await owner.query(
      `INSERT INTO "Evidence" (id, "organizationId", "leadId", "signalCode", "observedValue", status, "methodologyVersion", "observedAt", "expiresAt")
       VALUES ($1, $2, $3, 'SEO_TITLE', '{"present": true}', 'DETECTED', 'audit-http-v1', now() - interval '31 days', now() - interval '1 day')`,
      [randomUUID(), orgId, bom],
    );
    expect(await expireEvidences(prisma)).toBe(1);
    expect((await evidences(bom))[0]?.status).toBe("EXPIRED");
    expect(await expireEvidences(prisma)).toBe(0);
  });
});

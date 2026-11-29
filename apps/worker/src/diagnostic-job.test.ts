/** Diagnóstico em PDF (E10) com PostgreSQL real: worker gera o PDF e a função pública resolve o link. */
import { createHash, randomUUID } from "node:crypto";
import { createPrismaClient, type PrismaClient } from "@prospect-ai/db";
import { loadTestDatabaseEnv, resetTestDatabase } from "@prospect-ai/db/testing";
import { createShareToken } from "@prospect-ai/domain";
import type { BusinessProvider } from "@prospect-ai/providers";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { processNextJob } from "./worker.js";

const env = loadTestDatabaseEnv();
const owner = new pg.Client({ connectionString: env.ownerUrl });
const app = new pg.Client({ connectionString: env.appUrl });
let prisma: PrismaClient;
let orgId: string;
let userId: string;
let leadId: string;

const noProvider: BusinessProvider = { search: () => Promise.reject(new Error("sem busca")) };
const deps = () => ({
  prisma,
  provider: noProvider,
  pollMs: 50,
  lockSeconds: 60,
  retryBaseSeconds: 60,
  workerId: "w-diag",
  suppressionKey: "test-suppression-key-0123456789abcdef",
  auditFetcher: () => Promise.reject(new Error("sem rede")),
});

async function evidence(signal: string, value: object, status = "HUMAN_VERIFIED", expiresIn = "20 days") {
  const id = randomUUID();
  await owner.query(
    `INSERT INTO "Evidence" (id, "organizationId", "leadId", "signalCode", "sourceUrl", "observedValue", status, "methodologyVersion", "observedAt", "expiresAt", "verifiedAt")
     VALUES ($1, $2, $3, $4, 'https://exemplo.com.br/', $5, $6, 'audit-http-v1', now() - interval '2 days', now() + $7::interval, now() - interval '1 day')`,
    [id, orgId, leadId, signal, value, status, expiresIn],
  );
  return id;
}

async function enqueue(evidenceIds: string[]) {
  const diagnosticId = randomUUID();
  const versionId = randomUUID();
  const jobId = randomUUID();
  await owner.query(`INSERT INTO "Diagnostic" (id, "organizationId", "leadId", "currentVersion", "createdBy") VALUES ($1, $2, $3, 1, $4)`, [
    diagnosticId,
    orgId,
    leadId,
    userId,
  ]);
  await owner.query(
    `INSERT INTO "Job" (id, "organizationId", type, "idempotencyKey", "payloadHash", payload, "createdBy")
     VALUES ($1, $2, 'DIAGNOSTIC', $3, repeat('0', 64), $4, $5)`,
    [jobId, orgId, randomUUID(), { diagnosticId, versionId }, userId],
  );
  await owner.query(
    `INSERT INTO "DiagnosticVersion" (id, "organizationId", "diagnosticId", version, "evidenceIds", "jobId", "createdBy")
     VALUES ($1, $2, $3, 1, $4::uuid[], $5, $6)`,
    [versionId, orgId, diagnosticId, evidenceIds, jobId, userId],
  );
  return { diagnosticId, versionId, jobId };
}

beforeAll(async () => {
  prisma = createPrismaClient(env.appUrl);
  await owner.connect();
  await app.connect();
});

beforeEach(async () => {
  await resetTestDatabase(env.ownerUrl);
  orgId = randomUUID();
  userId = randomUUID();
  leadId = randomUUID();
  await owner.query(`INSERT INTO "Organization" (id, name) VALUES ($1, 'Agência Exemplo')`, [orgId]);
  await owner.query(`INSERT INTO "Membership" ("organizationId", "userId", role) VALUES ($1, $2, 'MEMBER')`, [orgId, userId]);
  await owner.query(
    `INSERT INTO "Lead" (id, "organizationId", name, "nameNormalized", domain) VALUES ($1, $2, 'Clínica Sorriso', 'clinica sorriso', 'exemplo.com.br')`,
    [leadId, orgId],
  );
});

afterAll(async () => {
  await prisma.$disconnect();
  await app.end();
  await owner.end();
});

describe("job DIAGNOSTIC", () => {
  it("gera PDF com hash conferido, conteúdo do snapshot e versão imutável", async () => {
    const a = await evidence("HTTPS_VALID", { valid: false });
    const b = await evidence("SEO_TITLE", { present: true, value: "Clínica Sorriso" });
    const { versionId, jobId } = await enqueue([a, b]);
    expect(await processNextJob(deps())).toBe("SUCCEEDED");

    const v = (await owner.query(`SELECT status, pdf, "pdfSha256", "pdfBytes", content FROM "DiagnosticVersion" WHERE id = $1`, [versionId])).rows[0];
    expect(v.status).toBe("READY");
    const pdf: Buffer = v.pdf;
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(v.pdfBytes).toBe(pdf.length);
    expect(createHash("sha256").update(pdf).digest("hex")).toBe(v.pdfSha256);
    expect(v.content).toMatchObject({ workspaceName: "Agência Exemplo", leadName: "Clínica Sorriso", issues: 1, version: 1 });
    expect(v.content.findings.map((f: { evidenceId: string }) => f.evidenceId)).toEqual([a, b]);
    expect((await owner.query(`SELECT result FROM "Job" WHERE id = $1`, [jobId])).rows[0].result).toMatchObject({ versionId, issues: 1 });

    // Imutável depois de pronta (mesmo para o dono do banco, pelo trigger).
    await expect(owner.query(`UPDATE "DiagnosticVersion" SET "pdfBytes" = 1 WHERE id = $1`, [versionId])).rejects.toThrow(/finalizada/);
  });

  it("falha se uma evidência deixou de ser válida desde o pedido", async () => {
    const a = await evidence("HTTPS_VALID", { valid: false }, "HUMAN_VERIFIED", "-1 minute");
    const { versionId } = await enqueue([a]);
    expect(await processNextJob(deps())).toBe("FAILED");
    expect((await owner.query(`SELECT status FROM "DiagnosticVersion" WHERE id = $1`, [versionId])).rows[0].status).toBe("FAILED");
  });

  it("link público: só válido, não expirado e não revogado; conta acessos", async () => {
    const a = await evidence("HTTPS_VALID", { valid: false });
    const { versionId } = await enqueue([a]);
    await processNextJob(deps());
    const share = createShareToken();
    const shareId = randomUUID();
    await owner.query(
      `INSERT INTO "DiagnosticShare" (id, "organizationId", "versionId", "tokenHash", "expiresAt", "createdBy") VALUES ($1, $2, $3, $4, now() + interval '30 days', $5)`,
      [shareId, orgId, versionId, share.hash, userId],
    );
    const resolve = async (hash: string) => (await app.query(`SELECT pdf, lead_name, version FROM app.resolve_report_share($1)`, [hash])).rows;

    const ok = await resolve(share.hash);
    expect(ok).toHaveLength(1);
    expect(ok[0].lead_name).toBe("Clínica Sorriso");
    expect((await resolve(createShareToken().hash)).length).toBe(0);
    expect((await resolve("não-é-hash")).length).toBe(0);
    expect((await owner.query(`SELECT "accessCount" FROM "DiagnosticShare" WHERE id = $1`, [shareId])).rows[0].accessCount).toBe(1);

    await owner.query(`UPDATE "DiagnosticShare" SET "revokedAt" = now() WHERE id = $1`, [shareId]);
    expect((await resolve(share.hash)).length).toBe(0);

    // app_user sem contexto não lê nada direto das tabelas (RLS).
    expect((await app.query(`SELECT * FROM "DiagnosticShare"`)).rowCount).toBe(0);
    expect((await app.query(`SELECT * FROM "DiagnosticVersion"`)).rowCount).toBe(0);
  });
});

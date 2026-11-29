/** Diagnósticos (E10): RLS e o que app_user pode alterar, com dois workspaces. */
import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadTestDatabaseEnv, resetTestDatabase } from "./testing.js";

const env = loadTestDatabaseEnv();
const owner = new pg.Client({ connectionString: env.ownerUrl });
const app = new pg.Client({ connectionString: env.appUrl });
const memberA = randomUUID();
const viewerA = randomUUID();
const ownerB = randomUUID();
let orgA: string;
let shareId: string;
let versionId: string;

async function asUser<T>(userId: string, fn: (db: pg.Client) => Promise<T>): Promise<T> {
  await app.query("BEGIN");
  try {
    await app.query("SELECT set_config('app.user_id', $1, true)", [userId]);
    const result = await fn(app);
    await app.query("COMMIT");
    return result;
  } catch (err) {
    await app.query("ROLLBACK");
    throw err;
  }
}

beforeAll(async () => {
  await owner.connect();
  await app.connect();
});

beforeEach(async () => {
  await resetTestDatabase(env.ownerUrl);
  orgA = randomUUID();
  const orgB = randomUUID();
  const leadId = randomUUID();
  const diagnosticId = randomUUID();
  const jobId = randomUUID();
  versionId = randomUUID();
  shareId = randomUUID();
  await owner.query(`INSERT INTO "Organization" (id, name) VALUES ($1, 'A'), ($2, 'B')`, [orgA, orgB]);
  await owner.query(
    `INSERT INTO "Membership" ("organizationId", "userId", role) VALUES ($1, $3, 'MEMBER'), ($1, $4, 'VIEWER'), ($2, $5, 'OWNER')`,
    [orgA, orgB, memberA, viewerA, ownerB],
  );
  await owner.query(`INSERT INTO "Lead" (id, "organizationId", name, "nameNormalized") VALUES ($1, $2, 'L', 'l')`, [leadId, orgA]);
  await owner.query(`INSERT INTO "Diagnostic" (id, "organizationId", "leadId", "currentVersion", "createdBy") VALUES ($1, $2, $3, 1, $4)`, [
    diagnosticId,
    orgA,
    leadId,
    memberA,
  ]);
  await owner.query(
    `INSERT INTO "Job" (id, "organizationId", type, "idempotencyKey", "payloadHash", payload, "createdBy", status) VALUES ($1, $2, 'DIAGNOSTIC', 'k', repeat('0', 64), '{}', $3, 'SUCCEEDED')`,
    [jobId, orgA, memberA],
  );
  await owner.query(
    `INSERT INTO "DiagnosticVersion" (id, "organizationId", "diagnosticId", version, "evidenceIds", "jobId", "createdBy", status, pdf, "pdfSha256", content, "readyAt")
     VALUES ($1, $2, $3, 1, ARRAY[gen_random_uuid()], $4, $5, 'READY', '\\x25504446', repeat('a', 64), '{}', now())`,
    [versionId, orgA, diagnosticId, jobId, memberA],
  );
  await owner.query(
    `INSERT INTO "DiagnosticShare" (id, "organizationId", "versionId", "tokenHash", "expiresAt", "createdBy") VALUES ($1, $2, $3, repeat('b', 64), now() + interval '30 days', $4)`,
    [shareId, orgA, versionId, memberA],
  );
});

afterAll(async () => {
  await app.end();
  await owner.end();
});

describe("diagnósticos e links", () => {
  it("outro workspace não vê; leitor vê mas não revoga", async () => {
    expect((await asUser(ownerB, (db) => db.query(`SELECT * FROM "DiagnosticShare"`))).rowCount).toBe(0);
    expect((await asUser(viewerA, (db) => db.query(`SELECT * FROM "DiagnosticVersion"`))).rowCount).toBe(1);
    const res = await asUser(viewerA, (db) => db.query(`UPDATE "DiagnosticShare" SET "revokedAt" = now(), "revokedBy" = $1`, [viewerA]));
    expect(res.rowCount).toBe(0);
  });

  it("membro só revoga em nome próprio; não mexe em contador, validade nem apaga", async () => {
    await expect(
      asUser(memberA, (db) => db.query(`UPDATE "DiagnosticShare" SET "revokedAt" = now(), "revokedBy" = $1`, [viewerA])),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(memberA, (db) => db.query(`UPDATE "DiagnosticShare" SET "accessCount" = 99`))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(memberA, (db) => db.query(`UPDATE "DiagnosticShare" SET "expiresAt" = now() + interval '1 year'`))).rejects.toMatchObject({
      code: "42501",
    });
    await expect(asUser(memberA, (db) => db.query(`DELETE FROM "DiagnosticShare"`))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(memberA, (db) => db.query(`DELETE FROM "DiagnosticVersion"`))).rejects.toMatchObject({ code: "42501" });
    await asUser(memberA, (db) => db.query(`UPDATE "DiagnosticShare" SET "revokedAt" = now(), "revokedBy" = $1 WHERE id = $2`, [memberA, shareId]));
  });

  it("versão pronta não muda e link não pode valer mais de 90 dias", async () => {
    await expect(asUser(memberA, (db) => db.query(`UPDATE "DiagnosticVersion" SET status = 'FAILED' WHERE id = $1`, [versionId]))).rejects.toThrow(
      /finalizada/,
    );
    await expect(
      asUser(memberA, (db) =>
        db.query(
          `INSERT INTO "DiagnosticShare" (id, "organizationId", "versionId", "tokenHash", "expiresAt", "createdBy") VALUES (gen_random_uuid(), $1, $2, repeat('c', 64), now() + interval '120 days', $3)`,
          [orgA, versionId, memberA],
        ),
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });
});

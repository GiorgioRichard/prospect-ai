/** RLS e privilégios da fila de jobs (ADR-007) e das candidatas a duplicata. */
import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadTestDatabaseEnv, resetTestDatabase } from "./testing.js";

const env = loadTestDatabaseEnv();
const owner = new pg.Client({ connectionString: env.ownerUrl });
const app = new pg.Client({ connectionString: env.appUrl });

const orgA = randomUUID();
const orgB = randomUUID();
const memberA = randomUUID();
const viewerA = randomUUID();
const ownerB = randomUUID();
const jobB = randomUUID();

async function asUser<T>(userId: string, fn: (db: pg.Client) => Promise<T>): Promise<T> {
  await app.query("BEGIN");
  try {
    await app.query("SELECT set_config('app.user_id', $1, true)", [userId]);
    return await fn(app);
  } finally {
    await app.query("ROLLBACK");
  }
}

const insertJob = (db: pg.Client, org: string, createdBy: string, id = randomUUID()) =>
  db.query(
    `INSERT INTO "Job" (id, "organizationId", type, "idempotencyKey", "payloadHash", payload, "createdBy")
     VALUES ($1, $2, 'OSM_SEARCH', $3, repeat('a', 64), '{}', $4)`,
    [id, org, randomUUID(), createdBy],
  );

beforeAll(async () => {
  await resetTestDatabase(env.ownerUrl);
  await owner.connect();
  await app.connect();
  await owner.query(`INSERT INTO "Organization" (id, name) VALUES ($1, 'A'), ($2, 'B')`, [orgA, orgB]);
  await owner.query(
    `INSERT INTO "Membership" ("organizationId", "userId", role) VALUES ($1, $3, 'MEMBER'), ($1, $4, 'VIEWER'), ($2, $5, 'OWNER')`,
    [orgA, orgB, memberA, viewerA, ownerB],
  );
  await insertJob(owner, orgB, ownerB, jobB);
});

afterAll(async () => {
  await app.end();
  await owner.end();
});

describe("RLS da fila de jobs", () => {
  it("A não vê nem cancela jobs de B", async () => {
    await asUser(memberA, async (db) => {
      expect((await db.query(`SELECT id FROM "Job"`)).rowCount).toBe(0);
      expect((await db.query(`UPDATE "Job" SET "cancelRequested" = true WHERE id = $1`, [jobB])).rowCount).toBe(0);
    });
  });

  it("MEMBER cria job em nome próprio; não em nome de outro nem em outro workspace", async () => {
    await asUser(memberA, async (db) => {
      expect((await insertJob(db, orgA, memberA)).rowCount).toBe(1);
    });
    await asUser(memberA, (db) => expect(insertJob(db, orgA, ownerB)).rejects.toMatchObject({ code: "42501" }));
    await asUser(memberA, (db) => expect(insertJob(db, orgB, memberA)).rejects.toMatchObject({ code: "42501" }));
  });

  it("VIEWER não cria job", async () => {
    await asUser(viewerA, (db) => expect(insertJob(db, orgA, viewerA)).rejects.toMatchObject({ code: "42501" }));
  });

  it("a aplicação não altera resultado, tentativas nem lock fora das funções do worker", async () => {
    const id = randomUUID();
    await insertJob(owner, orgA, memberA, id);
    for (const column of [`"result" = '{}'`, `"attempts" = 99`, `"lockedBy" = 'x'`, `"payload" = '{}'`]) {
      await asUser(memberA, (db) =>
        expect(db.query(`UPDATE "Job" SET ${column} WHERE id = $1`, [id])).rejects.toMatchObject({ code: "42501" }),
      );
    }
    await owner.query(`DELETE FROM "Job" WHERE id = $1`, [id]);
  });

  it("app_user não apaga jobs", async () => {
    await asUser(ownerB, (db) =>
      expect(db.query(`DELETE FROM "Job" WHERE id = $1`, [jobB])).rejects.toMatchObject({ code: "42501" }),
    );
  });
});

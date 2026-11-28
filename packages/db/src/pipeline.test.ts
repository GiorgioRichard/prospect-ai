/** Pipeline (E08): etapas válidas e histórico só de acréscimo, com a role app_user. */
import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadTestDatabaseEnv, resetTestDatabase } from "./testing.js";

const env = loadTestDatabaseEnv();
const owner = new pg.Client({ connectionString: env.ownerUrl });
const app = new pg.Client({ connectionString: env.appUrl });

let orgA: string;
let orgB: string;
let leadA: string;
const memberA = randomUUID();
const viewerA = randomUUID();
const ownerB = randomUUID();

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

const insertEvent = (db: pg.Client, org: string, actor: string | null, type = "NOTE") =>
  db.query(
    `INSERT INTO "LeadEvent" (id, "organizationId", "leadId", "actorId", type, payload) VALUES (gen_random_uuid(), $1, $2, $3, $4, '{"text": "x"}')`,
    [org, leadA, actor, type],
  );

beforeAll(async () => {
  await owner.connect();
  await app.connect();
});

beforeEach(async () => {
  await resetTestDatabase(env.ownerUrl);
  orgA = randomUUID();
  orgB = randomUUID();
  leadA = randomUUID();
  await owner.query(`INSERT INTO "Organization" (id, name) VALUES ($1, 'A'), ($2, 'B')`, [orgA, orgB]);
  await owner.query(
    `INSERT INTO "Membership" ("organizationId", "userId", role) VALUES ($1, $3, 'MEMBER'), ($1, $4, 'VIEWER'), ($2, $5, 'OWNER')`,
    [orgA, orgB, memberA, viewerA, ownerB],
  );
  await owner.query(`INSERT INTO "Lead" (id, "organizationId", name, "nameNormalized") VALUES ($1, $2, 'L', 'l')`, [leadA, orgA]);
});

afterAll(async () => {
  await app.end();
  await owner.end();
});

describe("etapas", () => {
  it("só aceita etapas do pipeline", async () => {
    await asUser(memberA, (db) => db.query(`UPDATE "Lead" SET stage = 'NEGOTIATING' WHERE id = $1`, [leadA]));
    await expect(asUser(memberA, (db) => db.query(`UPDATE "Lead" SET stage = 'CLOSED' WHERE id = $1`, [leadA]))).rejects.toMatchObject({
      code: "23514",
      constraint: "Lead_stage_valid",
    });
  });
});

describe("histórico do lead", () => {
  it("evento em nome de quem está logado; leitor e outro workspace não registram", async () => {
    await asUser(memberA, (db) => insertEvent(db, orgA, memberA));
    await expect(asUser(memberA, (db) => insertEvent(db, orgA, viewerA))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(memberA, (db) => insertEvent(db, orgA, null))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(viewerA, (db) => insertEvent(db, orgA, viewerA))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(ownerB, (db) => insertEvent(db, orgA, ownerB))).rejects.toMatchObject({ code: "42501" });
    expect((await asUser(viewerA, (db) => db.query(`SELECT * FROM "LeadEvent"`))).rowCount).toBe(1);
    expect((await asUser(ownerB, (db) => db.query(`SELECT * FROM "LeadEvent"`))).rowCount).toBe(0);
  });

  it("não pode ser editado nem apagado; tipo precisa ser conhecido", async () => {
    await asUser(memberA, (db) => insertEvent(db, orgA, memberA));
    await expect(asUser(memberA, (db) => db.query(`UPDATE "LeadEvent" SET payload = '{}'`))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(memberA, (db) => db.query(`DELETE FROM "LeadEvent"`))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(memberA, (db) => insertEvent(db, orgA, memberA, "HACK"))).rejects.toMatchObject({ code: "23514" });
  });
});

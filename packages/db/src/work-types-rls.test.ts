/** Tipo de trabalho do lead (E18): RLS com dois workspaces, autoria, leitores e junção de duplicados. */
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
let leadB: string;
const memberA = randomUUID();
const viewerA = randomUUID();
const ownerB = randomUUID();

async function asUser<T>(userId: string | null, fn: (db: pg.Client) => Promise<T>): Promise<T> {
  await app.query("BEGIN");
  try {
    if (userId) await app.query("SELECT set_config('app.user_id', $1, true)", [userId]);
    const result = await fn(app);
    await app.query("COMMIT");
    return result;
  } catch (err) {
    await app.query("ROLLBACK");
    throw err;
  }
}

async function lead(org: string, name: string) {
  const id = randomUUID();
  await owner.query(`INSERT INTO "Lead" (id, "organizationId", name, "nameNormalized") VALUES ($1, $2, $3, $3)`, [id, org, name]);
  return id;
}

const insertType = (db: pg.Client, org: string, leadId: string, workType: string, setBy: string, origin = "MANUAL") =>
  db.query(`INSERT INTO "LeadWorkType" ("organizationId", "leadId", "workType", origin, "setBy") VALUES ($1, $2, $3, $4, $5)`, [
    org,
    leadId,
    workType,
    origin,
    setBy,
  ]);

beforeAll(async () => {
  await owner.connect();
  await app.connect();
});

beforeEach(async () => {
  await resetTestDatabase(env.ownerUrl);
  orgA = randomUUID();
  orgB = randomUUID();
  await owner.query(`INSERT INTO "Organization" (id, name) VALUES ($1, 'A'), ($2, 'B')`, [orgA, orgB]);
  await owner.query(
    `INSERT INTO "Membership" ("organizationId", "userId", role) VALUES ($1, $3, 'MEMBER'), ($1, $4, 'VIEWER'), ($2, $5, 'OWNER')`,
    [orgA, orgB, memberA, viewerA, ownerB],
  );
  leadA = await lead(orgA, "lead a");
  leadB = await lead(orgB, "lead b");
});

afterAll(async () => {
  await owner.end();
  await app.end();
});

describe("LeadWorkType", () => {
  it("membro marca e desmarca no próprio workspace; cada workspace só vê os seus", async () => {
    await asUser(memberA, (db) => insertType(db, orgA, leadA, "WEBSITE", memberA));
    await asUser(ownerB, (db) => insertType(db, orgB, leadB, "PRINT", ownerB, "SUGGESTED"));

    const seenA = await asUser(memberA, (db) => db.query(`SELECT "workType" FROM "LeadWorkType"`));
    expect(seenA.rows).toEqual([{ workType: "WEBSITE" }]);
    const seenB = await asUser(ownerB, (db) => db.query(`SELECT "workType" FROM "LeadWorkType"`));
    expect(seenB.rows).toEqual([{ workType: "PRINT" }]);

    const deleted = await asUser(memberA, (db) => db.query(`DELETE FROM "LeadWorkType" WHERE "leadId" = $1`, [leadA]));
    expect(deleted.rowCount).toBe(1);
  });

  it("não grava nem apaga no workspace alheio", async () => {
    await expect(asUser(memberA, (db) => insertType(db, orgB, leadB, "WEBSITE", memberA))).rejects.toMatchObject({ code: "42501" });
    await insertType(owner, orgB, leadB, "SEO", ownerB);
    const deleted = await asUser(memberA, (db) => db.query(`DELETE FROM "LeadWorkType" WHERE "leadId" = $1`, [leadB]));
    expect(deleted.rowCount).toBe(0);
  });

  it("leitor vê mas não altera", async () => {
    await insertType(owner, orgA, leadA, "SEO", memberA);
    const seen = await asUser(viewerA, (db) => db.query(`SELECT 1 FROM "LeadWorkType"`));
    expect(seen.rowCount).toBe(1);
    await expect(asUser(viewerA, (db) => insertType(db, orgA, leadA, "WEBSITE", viewerA))).rejects.toMatchObject({ code: "42501" });
    const deleted = await asUser(viewerA, (db) => db.query(`DELETE FROM "LeadWorkType"`));
    expect(deleted.rowCount).toBe(0);
  });

  it("autoria é forçada, sem UPDATE e sem usuário nada passa", async () => {
    await expect(asUser(memberA, (db) => insertType(db, orgA, leadA, "WEBSITE", viewerA))).rejects.toMatchObject({ code: "42501" });
    await insertType(owner, orgA, leadA, "SEO", memberA);
    await expect(asUser(memberA, (db) => db.query(`UPDATE "LeadWorkType" SET origin = 'SUGGESTED'`))).rejects.toMatchObject({ code: "42501" });
    const anon = await asUser(null, (db) => db.query(`SELECT 1 FROM "LeadWorkType"`));
    expect(anon.rowCount).toBe(0);
  });

  it("recusa código fora do catálogo, origem inválida e lead de outro workspace", async () => {
    await expect(insertType(owner, orgA, leadA, "TATTOO", memberA)).rejects.toMatchObject({ constraint: "LeadWorkType_workType_valid" });
    await expect(insertType(owner, orgA, leadA, "WEBSITE", memberA, "AUTO")).rejects.toMatchObject({ constraint: "LeadWorkType_origin_valid" });
    await expect(insertType(owner, orgA, leadB, "WEBSITE", memberA)).rejects.toMatchObject({ code: "23503" });
  });

  it("histórico aceita WORK_TYPES_CHANGED", async () => {
    await asUser(memberA, (db) =>
      db.query(
        `INSERT INTO "LeadEvent" (id, "organizationId", "leadId", "actorId", type, payload)
         VALUES (gen_random_uuid(), $1, $2, $3, 'WORK_TYPES_CHANGED', '{"from":[],"to":["WEBSITE"]}')`,
        [orgA, leadA, memberA],
      ),
    );
  });

  it("juntar duplicados leva os tipos do removido sem repetir", async () => {
    const dup = await lead(orgA, "lead a dup");
    await insertType(owner, orgA, leadA, "WEBSITE", memberA);
    await insertType(owner, orgA, dup, "WEBSITE", memberA, "SUGGESTED");
    await insertType(owner, orgA, dup, "PRINT", memberA);
    const candidate = randomUUID();
    await owner.query(
      `INSERT INTO "LeadDuplicateCandidate" (id, "organizationId", "leadId", "existingLeadId", reason) VALUES ($1, $2, $3, $4, 'NAME_CITY')`,
      [candidate, orgA, dup, leadA],
    );
    await asUser(memberA, (db) => db.query(`SELECT app.merge_leads($1)`, [candidate]));
    const { rows } = await owner.query(`SELECT "workType", origin FROM "LeadWorkType" WHERE "leadId" = $1 ORDER BY "workType"`, [leadA]);
    expect(rows).toEqual([
      { workType: "PRINT", origin: "MANUAL" },
      { workType: "WEBSITE", origin: "MANUAL" },
    ]);
  });
});

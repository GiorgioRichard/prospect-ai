/** Junção e descarte de duplicatas (E04b) direto no SQL, com a role app_user. */
import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadTestDatabaseEnv, resetTestDatabase } from "./testing.js";

const env = loadTestDatabaseEnv();
const owner = new pg.Client({ connectionString: env.ownerUrl });
const app = new pg.Client({ connectionString: env.appUrl });

let orgA: string;
let orgB: string;
const memberA = randomUUID();
const viewerA = randomUUID();
const ownerB = randomUUID();

async function asUser<T>(userId: string, fn: (db: pg.Client) => Promise<T>, commit = false): Promise<T> {
  await app.query("BEGIN");
  try {
    await app.query("SELECT set_config('app.user_id', $1, true)", [userId]);
    const result = await fn(app);
    await app.query(commit ? "COMMIT" : "ROLLBACK");
    return result;
  } catch (err) {
    await app.query("ROLLBACK");
    throw err;
  }
}

async function lead(org: string, name: string, fields: Record<string, string | number | null> = {}, createdAt = "now()") {
  const id = randomUUID();
  const cols = Object.keys(fields);
  await owner.query(
    `INSERT INTO "Lead" (id, "organizationId", name, "nameNormalized", "createdAt"${cols.map((c) => `, "${c}"`).join("")})
     VALUES ($1, $2, $3, lower($3), ${createdAt}${cols.map((_, i) => `, $${i + 4}`).join("")})`,
    [id, org, name, ...Object.values(fields)],
  );
  return id;
}

async function candidate(org: string, leadId: string, existingLeadId: string) {
  const id = randomUUID();
  await owner.query(
    `INSERT INTO "LeadDuplicateCandidate" (id, "organizationId", "leadId", "existingLeadId", reason) VALUES ($1, $2, $3, $4, 'NAME_AND_CITY')`,
    [id, org, leadId, existingLeadId],
  );
  return id;
}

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
});

afterAll(async () => {
  await app.end();
  await owner.end();
});

describe("app.merge_leads", () => {
  it("MEMBER junta: mantém o mais antigo, preenche vazios, move fontes e registra auditoria", async () => {
    const kept = await lead(orgA, "Odonto Vila", { domain: "vila.com.br", phone: null }, "now() - interval '1 day'");
    const removed = await lead(orgA, "Odonto Vila LTDA", { domain: "outro.com.br", phone: "+551932345678" });
    await owner.query(
      `INSERT INTO "LeadSource" (id, "organizationId", "leadId", provider, "externalId") VALUES ($1, $2, $3, 'OSM', 'node/1')`,
      [randomUUID(), orgA, removed],
    );
    const c = await candidate(orgA, removed, kept);

    const result = await asUser(memberA, (db) => db.query<{ id: string }>(`SELECT app.merge_leads($1) AS id`, [c]), true);
    expect(result.rows[0]?.id).toBe(kept);

    const keptRow = (await owner.query(`SELECT domain, phone, version FROM "Lead" WHERE id = $1`, [kept])).rows[0];
    expect(keptRow).toEqual({ domain: "vila.com.br", phone: "+551932345678", version: 1 });
    expect((await owner.query(`SELECT 1 FROM "Lead" WHERE id = $1`, [removed])).rowCount).toBe(0);
    expect((await owner.query(`SELECT "leadId" FROM "LeadSource"`)).rows).toEqual([{ leadId: kept }]);
    const event = (await owner.query(`SELECT type, "actorId", payload FROM "LeadEvent" WHERE "leadId" = $1`, [kept])).rows[0];
    expect(event).toMatchObject({ type: "LEAD_MERGED", actorId: memberA, payload: { mergedLeadId: removed } });
    expect((await owner.query(`SELECT 1 FROM "LeadDuplicateCandidate"`)).rowCount).toBe(0);
  });

  it("reaponta outras candidatas que envolviam o lead removido", async () => {
    const kept = await lead(orgA, "A", {}, "now() - interval '2 day'");
    const removed = await lead(orgA, "A2", {}, "now() - interval '1 day'");
    const third = await lead(orgA, "A3");
    const c = await candidate(orgA, removed, kept);
    await candidate(orgA, third, removed);

    await asUser(memberA, (db) => db.query(`SELECT app.merge_leads($1)`, [c]), true);
    const rows = (await owner.query(`SELECT "leadId", "existingLeadId" FROM "LeadDuplicateCandidate"`)).rows;
    expect(rows).toEqual([{ leadId: third, existingLeadId: kept }]);
  });

  it("VIEWER, outro tenant e usuário sem contexto não juntam (não revela existência)", async () => {
    const kept = await lead(orgA, "B");
    const removed = await lead(orgA, "B2");
    const c = await candidate(orgA, removed, kept);
    for (const user of [viewerA, ownerB]) {
      await expect(asUser(user, (db) => db.query(`SELECT app.merge_leads($1)`, [c]))).rejects.toMatchObject({
        code: "P0002",
      });
    }
    await app.query("BEGIN");
    await expect(app.query(`SELECT app.merge_leads($1)`, [c])).rejects.toMatchObject({ code: "P0002" });
    await app.query("ROLLBACK");
    expect((await owner.query(`SELECT 1 FROM "Lead"`)).rowCount).toBe(2);
  });

  it("candidata já descartada não pode ser juntada", async () => {
    const c = await candidate(orgA, await lead(orgA, "C2"), await lead(orgA, "C"));
    await owner.query(`UPDATE "LeadDuplicateCandidate" SET status = 'DISMISSED' WHERE id = $1`, [c]);
    await expect(asUser(memberA, (db) => db.query(`SELECT app.merge_leads($1)`, [c]))).rejects.toMatchObject({
      code: "55000",
    });
  });
});

describe("descartar candidata (RLS)", () => {
  it("MEMBER descarta; VIEWER e outro tenant não", async () => {
    const c = await candidate(orgA, await lead(orgA, "D2"), await lead(orgA, "D"));
    const update = (db: pg.Client) =>
      db.query(`UPDATE "LeadDuplicateCandidate" SET status = 'DISMISSED' WHERE id = $1`, [c]);
    expect((await asUser(viewerA, update)).rowCount).toBe(0);
    expect((await asUser(ownerB, update)).rowCount).toBe(0);
    expect((await asUser(memberA, update)).rowCount).toBe(1);
  });
});

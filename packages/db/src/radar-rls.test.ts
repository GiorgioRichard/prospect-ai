/** Radar semanal (E07): RLS, snapshot imutável, uma execução por semana e agendamento. */
import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadTestDatabaseEnv, resetTestDatabase } from "./testing.js";

const env = loadTestDatabaseEnv();
const owner = new pg.Client({ connectionString: env.ownerUrl });
const app = new pg.Client({ connectionString: env.appUrl });

let orgA: string;
let orgB: string;
let profileA: string;
let leadA: string;
const memberA = randomUUID();
const viewerA = randomUUID();
const ownerB = randomUUID();
const WEEK = "2026-11-23";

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

async function profile(org: string, updatedBy: string, name = "Perfil") {
  const id = randomUUID();
  await owner.query(
    `INSERT INTO "CommercialProfile" (id, "organizationId", name, services, niches, "createdBy", "updatedBy")
     VALUES ($1, $2, $3, '{SEO}', '{DENTISTRY}', $4, $4)`,
    [id, org, name, updatedBy],
  );
  return id;
}

async function run(org: string, profileId: string, week = WEEK) {
  const jobId = randomUUID();
  const id = randomUUID();
  await owner.query(
    `INSERT INTO "Job" (id, "organizationId", type, "idempotencyKey", "payloadHash", payload, "createdBy", status)
     VALUES ($1, $2, 'RADAR', $3, repeat('0', 64), '{}', $4, 'SUCCEEDED')`,
    [jobId, org, randomUUID(), memberA],
  );
  await owner.query(
    `INSERT INTO "RadarRun" (id, "organizationId", "profileId", "weekStart", trigger, "jobId", "methodologyVersion", "createdBy")
     VALUES ($1, $2, $3, $4, 'MANUAL', $5, 'score-v1-proposed', $6)`,
    [id, org, profileId, week, jobId, memberA],
  );
  return id;
}

const insertItem = (db: pg.Client, org: string, runId: string, leadId: string, rank = 1) =>
  db.query(
    `INSERT INTO "RadarItem" (id, "organizationId", "runId", "leadId", rank, service, points, "scoreClass", coverage, confidence, factors, "evidenceIds", action, services)
     VALUES (gen_random_uuid(), $1, $2, $3, $4, 'SEO', 70, 'B', 0.85, 'HIGH', '{}', '{}', 'PREPARE_DIAGNOSTIC', '[]') RETURNING id`,
    [org, runId, leadId, rank],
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
  profileA = await profile(orgA, memberA);
});

afterAll(async () => {
  await app.end();
  await owner.end();
});

describe("RLS do radar", () => {
  it("membro grava snapshot; leitor e outro workspace não; ninguém altera nem apaga itens", async () => {
    const runA = await run(orgA, profileA);
    const { rows } = await asUser(memberA, (db) => insertItem(db, orgA, runA, leadA));
    await expect(asUser(viewerA, (db) => insertItem(db, orgA, runA, leadA, 2))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(ownerB, (db) => insertItem(db, orgA, runA, leadA, 2))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(memberA, (db) => db.query(`UPDATE "RadarItem" SET points = 99`))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(memberA, (db) => db.query(`DELETE FROM "RadarItem"`))).rejects.toMatchObject({ code: "42501" });
    // Da execução só mudam os contadores.
    await expect(asUser(memberA, (db) => db.query(`UPDATE "RadarRun" SET "weekStart" = '2026-11-30'`))).rejects.toMatchObject({
      code: "42501",
    });
    await asUser(memberA, (db) => db.query(`UPDATE "RadarRun" SET "itemCount" = 1 WHERE id = $1`, [runA]));

    expect((await asUser(ownerB, (db) => db.query(`SELECT * FROM "RadarItem"`))).rowCount).toBe(0);
    expect((await asUser(viewerA, (db) => db.query(`SELECT * FROM "RadarItem"`))).rowCount).toBe(1);

    // Feedback: em nome próprio, um por pessoa.
    const itemId = rows[0].id as string;
    const fb = (userId: string, relevant: boolean) =>
      asUser(userId, (db) =>
        db.query(
          `INSERT INTO "RadarFeedback" (id, "organizationId", "itemId", "userId", relevant, "updatedAt") VALUES (gen_random_uuid(), $1, $2, $3, $4, now())`,
          [orgA, itemId, userId, relevant],
        ),
      );
    await fb(memberA, true);
    await expect(fb(memberA, false)).rejects.toMatchObject({ code: "23505" });
    await expect(
      asUser(memberA, (db) =>
        db.query(
          `INSERT INTO "RadarFeedback" (id, "organizationId", "itemId", "userId", relevant, "updatedAt") VALUES (gen_random_uuid(), $1, $2, $3, true, now())`,
          [orgA, itemId, viewerA],
        ),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("uma execução por perfil e semana; semana precisa começar na segunda", async () => {
    await run(orgA, profileA);
    await expect(run(orgA, profileA)).rejects.toMatchObject({ code: "23505" });
    await expect(run(orgA, profileA, "2026-11-24")).rejects.toMatchObject({ code: "23514" });
  });
});

describe("app.enqueue_weekly_radars", () => {
  it("cria uma execução por perfil sem radar, em nome de quem editou, e não duplica", async () => {
    const profileB = await profile(orgB, ownerB);
    const n = await asUser(null, (db) => db.query<{ n: number }>(`SELECT app.enqueue_weekly_radars($1::date) AS n`, [WEEK]));
    expect(n.rows[0]?.n).toBe(2);
    const runs = await owner.query(
      `SELECT r."profileId", r.trigger, r."createdBy", j.type, j.status, j."createdBy" AS "jobCreatedBy", j.payload
         FROM "RadarRun" r JOIN "Job" j ON j.id = r."jobId" ORDER BY r."profileId" = $1 DESC`,
      [profileA],
    );
    expect(runs.rows).toEqual([
      expect.objectContaining({ profileId: profileA, trigger: "SCHEDULED", createdBy: memberA, type: "RADAR", status: "QUEUED", jobCreatedBy: memberA, payload: { profileId: profileA, weekStart: WEEK } }),
      expect.objectContaining({ profileId: profileB, createdBy: ownerB }),
    ]);
    const again = await asUser(null, (db) => db.query<{ n: number }>(`SELECT app.enqueue_weekly_radars($1::date) AS n`, [WEEK]));
    expect(again.rows[0]?.n).toBe(0);
  });

  it("pula perfil cujo editor saiu ou virou leitor e workspace com job ativo", async () => {
    await owner.query(`UPDATE "CommercialProfile" SET "updatedBy" = $1 WHERE id = $2`, [viewerA, profileA]);
    const profileB = await profile(orgB, ownerB);
    await owner.query(
      `INSERT INTO "Job" (id, "organizationId", type, "idempotencyKey", "payloadHash", payload, "createdBy")
       VALUES (gen_random_uuid(), $1, 'AUDIT', 'ativo', repeat('0', 64), '{"leadIds": []}', $2)`,
      [orgB, ownerB],
    );
    const n = await asUser(null, (db) => db.query<{ n: number }>(`SELECT app.enqueue_weekly_radars($1::date) AS n`, [WEEK]));
    expect(n.rows[0]?.n).toBe(0);
    expect((await owner.query(`SELECT count(*)::int AS n FROM "RadarRun" WHERE "profileId" = $1`, [profileB])).rows[0].n).toBe(0);
  });
});

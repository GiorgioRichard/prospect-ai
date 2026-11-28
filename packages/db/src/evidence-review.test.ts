/** Revisão, imutabilidade e expiração de evidências (E06) direto no SQL, com a role app_user. */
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

async function evidence(org: string, leadId: string, opts: { status?: string; expiresIn?: string | null } = {}) {
  const id = randomUUID();
  const expires = opts.expiresIn === null ? "NULL" : `now() + interval '${opts.expiresIn ?? "30 days"}'`;
  await owner.query(
    `INSERT INTO "Evidence" (id, "organizationId", "leadId", "signalCode", "observedValue", status, "methodologyVersion", "observedAt", "expiresAt")
     VALUES ($1, $2, $3, 'HTTPS_VALID', '{"valid": true}', $4, 'audit-http-v1', now() - interval '40 days', ${expires})`,
    [id, org, leadId, opts.status ?? "DETECTED"],
  );
  return id;
}

const insertReview = (
  db: pg.Client,
  org: string,
  evidenceId: string,
  reviewer: string | null,
  reason = "HUMAN",
  decision: string | null = "APPROVE",
) =>
  db.query(
    `INSERT INTO "EvidenceReview" (id, "organizationId", "evidenceId", reason, decision, "fromStatus", "toStatus", "reviewerId")
     VALUES (gen_random_uuid(), $1, $2, $3, $4, 'DETECTED', 'HUMAN_VERIFIED', $5)`,
    [org, evidenceId, reason, decision, reviewer],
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

describe("histórico de revisões", () => {
  it("membro registra revisão em seu nome; leitor e outro workspace não", async () => {
    const ev = await evidence(orgA, leadA);
    await asUser(memberA, (db) => insertReview(db, orgA, ev, memberA));
    await expect(asUser(memberA, (db) => insertReview(db, orgA, ev, viewerA))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(viewerA, (db) => insertReview(db, orgA, ev, viewerA))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(ownerB, (db) => insertReview(db, orgA, ev, ownerB))).rejects.toMatchObject({ code: "42501" });
    // TTL só pela função de expiração.
    await expect(asUser(memberA, (db) => insertReview(db, orgA, ev, null, "TTL", null))).rejects.toMatchObject({ code: "42501" });

    expect((await asUser(memberA, (db) => db.query(`SELECT * FROM "EvidenceReview"`))).rowCount).toBe(1);
    expect((await asUser(ownerB, (db) => db.query(`SELECT * FROM "EvidenceReview"`))).rowCount).toBe(0);
  });

  it("não pode ser editado nem apagado", async () => {
    const ev = await evidence(orgA, leadA);
    await asUser(memberA, (db) => insertReview(db, orgA, ev, memberA));
    await expect(asUser(memberA, (db) => db.query(`UPDATE "EvidenceReview" SET note = 'x'`))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(memberA, (db) => db.query(`DELETE FROM "EvidenceReview"`))).rejects.toMatchObject({ code: "42501" });
  });

  it("rejeição exige nota", async () => {
    const ev = await evidence(orgA, leadA);
    await expect(
      asUser(memberA, (db) =>
        db.query(
          `INSERT INTO "EvidenceReview" (id, "organizationId", "evidenceId", reason, decision, "fromStatus", "toStatus", "reviewerId", note)
           VALUES (gen_random_uuid(), $1, $2, 'HUMAN', 'REJECT', 'DETECTED', 'REJECTED', $3, '  ')`,
          [orgA, ev, memberA],
        ),
      ),
    ).rejects.toMatchObject({ code: "23514", constraint: "EvidenceReview_reject_needs_note" });
  });

  it("some junto quando o lead é apagado (cascata)", async () => {
    const ev = await evidence(orgA, leadA);
    await asUser(memberA, (db) => insertReview(db, orgA, ev, memberA));
    await owner.query(`DELETE FROM "Lead" WHERE id = $1`, [leadA]);
    expect((await owner.query(`SELECT count(*)::int AS n FROM "EvidenceReview"`)).rows[0].n).toBe(0);
  });
});

describe("imutabilidade da evidência", () => {
  it("o que foi observado não muda; estado e revisor mudam", async () => {
    const ev = await evidence(orgA, leadA);
    await expect(
      asUser(memberA, (db) => db.query(`UPDATE "Evidence" SET "observedValue" = '{"valid": false}' WHERE id = $1`, [ev])),
    ).rejects.toThrow(/não pode ser alterado/);
    await expect(
      asUser(memberA, (db) => db.query(`UPDATE "Evidence" SET "expiresAt" = now() + interval '1 year' WHERE id = $1`, [ev])),
    ).rejects.toThrow(/não pode ser alterado/);
    await asUser(memberA, (db) =>
      db.query(`UPDATE "Evidence" SET status = 'HUMAN_VERIFIED', "verifiedBy" = $2, "verifiedAt" = now() WHERE id = $1`, [ev, memberA]),
    );
    expect((await owner.query(`SELECT status FROM "Evidence" WHERE id = $1`, [ev])).rows[0].status).toBe("HUMAN_VERIFIED");
  });

  it("expirada não volta a valer", async () => {
    const ev = await evidence(orgA, leadA, { status: "EXPIRED" });
    await expect(asUser(memberA, (db) => db.query(`UPDATE "Evidence" SET status = 'HUMAN_VERIFIED' WHERE id = $1`, [ev]))).rejects.toThrow(
      /expirada/,
    );
  });
});

describe("app.expire_evidences", () => {
  it("expira as vencidas de todos os workspaces, registra TTL e preserva rejeitadas", async () => {
    const leadB = randomUUID();
    await owner.query(`INSERT INTO "Lead" (id, "organizationId", name, "nameNormalized") VALUES ($1, $2, 'LB', 'lb')`, [leadB, orgB]);
    const dueA = await evidence(orgA, leadA, { status: "HUMAN_VERIFIED", expiresIn: "-1 hour" });
    const dueB = await evidence(orgB, leadB, { expiresIn: "-1 day" });
    const rejected = await evidence(orgA, leadA, { status: "REJECTED", expiresIn: "-1 day" });
    const valid = await evidence(orgA, leadA);
    const noTtl = await evidence(orgA, leadA, { expiresIn: null });

    const n = await asUser(null, (db) => db.query<{ n: number }>(`SELECT app.expire_evidences() AS n`));
    expect(n.rows[0]?.n).toBe(2);

    const statuses = await owner.query<{ id: string; status: string }>(`SELECT id, status FROM "Evidence"`);
    const byId = new Map(statuses.rows.map((r) => [r.id, r.status]));
    expect(byId.get(dueA)).toBe("EXPIRED");
    expect(byId.get(dueB)).toBe("EXPIRED");
    expect(byId.get(rejected)).toBe("REJECTED");
    expect(byId.get(valid)).toBe("DETECTED");
    expect(byId.get(noTtl)).toBe("DETECTED");

    const reviews = await owner.query(
      `SELECT "evidenceId", reason, "fromStatus", "toStatus", "reviewerId" FROM "EvidenceReview" ORDER BY "fromStatus"`,
    );
    expect(reviews.rows).toEqual([
      { evidenceId: dueB, reason: "TTL", fromStatus: "DETECTED", toStatus: "EXPIRED", reviewerId: null },
      { evidenceId: dueA, reason: "TTL", fromStatus: "HUMAN_VERIFIED", toStatus: "EXPIRED", reviewerId: null },
    ]);
    // Rodar de novo não expira nada.
    expect((await asUser(null, (db) => db.query<{ n: number }>(`SELECT app.expire_evidences() AS n`))).rows[0]?.n).toBe(0);
  });
});

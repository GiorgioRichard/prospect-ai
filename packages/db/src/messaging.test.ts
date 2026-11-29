/** Supressão, templates e mensagens (E09) direto no SQL, com a role app_user. */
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
const ownerA = randomUUID();
const memberA = randomUUID();
const viewerA = randomUUID();
const ownerB = randomUUID();
const HASH = "a".repeat(64);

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

const suppress = (db: pg.Client, org: string, by: string, hash = HASH) =>
  db.query(`INSERT INTO "Suppression" ("organizationId", channel, "contactHash", reason, "createdBy") VALUES ($1, 'EMAIL', $2, 'OPT_OUT_REQUEST', $3)`, [
    org,
    hash,
    by,
  ]);

async function template(org: string) {
  const id = randomUUID();
  const versionId = randomUUID();
  await owner.query(`INSERT INTO "MessageTemplate" (id, "organizationId", name, channel, "createdBy") VALUES ($1, $2, 'T', 'EMAIL', $3)`, [
    id,
    org,
    ownerA,
  ]);
  await owner.query(
    `INSERT INTO "MessageTemplateVersion" (id, "organizationId", "templateId", version, body, "createdBy") VALUES ($1, $2, $3, 1, 'Olá', $4)`,
    [versionId, org, id, ownerA],
  );
  return { id, versionId };
}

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
    `INSERT INTO "Membership" ("organizationId", "userId", role) VALUES ($1, $3, 'OWNER'), ($1, $4, 'MEMBER'), ($1, $5, 'VIEWER'), ($2, $6, 'OWNER')`,
    [orgA, orgB, ownerA, memberA, viewerA, ownerB],
  );
  await owner.query(`INSERT INTO "Lead" (id, "organizationId", name, "nameNormalized") VALUES ($1, $2, 'L', 'l')`, [leadA, orgA]);
});

afterAll(async () => {
  await app.end();
  await owner.end();
});

describe("supressão", () => {
  it("membro registra em seu nome; leitor e outro workspace não; ninguém remove nem altera", async () => {
    await asUser(memberA, (db) => suppress(db, orgA, memberA));
    await expect(asUser(memberA, (db) => suppress(db, orgA, ownerA, "b".repeat(64)))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(viewerA, (db) => suppress(db, orgA, viewerA, "c".repeat(64)))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(ownerB, (db) => suppress(db, orgA, ownerB, "d".repeat(64)))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(ownerA, (db) => db.query(`DELETE FROM "Suppression"`))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(ownerA, (db) => db.query(`UPDATE "Suppression" SET reason = 'OTHER'`))).rejects.toMatchObject({ code: "42501" });
    expect((await asUser(ownerB, (db) => db.query(`SELECT * FROM "Suppression"`))).rowCount).toBe(0);
  });
  it("só aceita hash hexadecimal (nunca o contato em claro)", async () => {
    await expect(asUser(memberA, (db) => suppress(db, orgA, memberA, "contato@exemplo.com"))).rejects.toMatchObject({ code: "23514" });
  });
});

describe("apagar o workspace", () => {
  it("remove supressões, templates e mensagens em cascata (sem órfãos)", async () => {
    const t = await template(orgA);
    await owner.query(
      `INSERT INTO "Message" (id, "organizationId", "leadId", "templateVersionId", channel, recipient, body, "createdBy")
       VALUES (gen_random_uuid(), $1, $2, $3, 'EMAIL', 'a@b.com', 'Olá', $4)`,
      [orgA, leadA, t.versionId, memberA],
    );
    await owner.query(`INSERT INTO "Suppression" ("organizationId", channel, "contactHash", "createdBy") VALUES ($1, 'EMAIL', $2, $3)`, [orgA, HASH, memberA]);
    await owner.query(`DELETE FROM "Organization" WHERE id = $1`, [orgA]);
    for (const table of ["Suppression", "MessageTemplate", "MessageTemplateVersion", "Message"]) {
      expect((await owner.query(`SELECT count(*)::int AS n FROM "${table}" WHERE "organizationId" = $1`, [orgA])).rows[0].n).toBe(0);
    }
  });
});

describe("templates e mensagens", () => {
  it("templates: só OWNER/ADMIN criam; versões não mudam", async () => {
    await expect(
      asUser(memberA, (db) =>
        db.query(`INSERT INTO "MessageTemplate" (id, "organizationId", name, channel, "createdBy") VALUES (gen_random_uuid(), $1, 'X', 'EMAIL', $2)`, [
          orgA,
          memberA,
        ]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
    const t = await template(orgA);
    await expect(asUser(ownerA, (db) => db.query(`UPDATE "MessageTemplateVersion" SET body = 'outro'`))).rejects.toMatchObject({ code: "42501" });
    expect((await asUser(viewerA, (db) => db.query(`SELECT * FROM "MessageTemplateVersion" WHERE id = $1`, [t.versionId]))).rowCount).toBe(1);
  });

  it("mensagem: texto imutável e só sai de rascunho uma vez", async () => {
    const t = await template(orgA);
    const id = randomUUID();
    await asUser(memberA, (db) =>
      db.query(
        `INSERT INTO "Message" (id, "organizationId", "leadId", "templateVersionId", channel, recipient, body, "createdBy")
         VALUES ($1, $2, $3, $4, 'EMAIL', 'a@b.com', 'Olá', $5)`,
        [id, orgA, leadA, t.versionId, memberA],
      ),
    );
    await expect(asUser(memberA, (db) => db.query(`UPDATE "Message" SET body = 'mudei' WHERE id = $1`, [id]))).rejects.toThrow(
      /não pode ser alterado/,
    );
    // SENT exige data, autor e data de confirmação.
    await expect(asUser(memberA, (db) => db.query(`UPDATE "Message" SET status = 'SENT' WHERE id = $1`, [id]))).rejects.toMatchObject({
      code: "23514",
    });
    await asUser(memberA, (db) =>
      db.query(`UPDATE "Message" SET status = 'SENT', "sentAt" = now(), "confirmedBy" = $2, "confirmedAt" = now() WHERE id = $1`, [id, memberA]),
    );
    await expect(asUser(memberA, (db) => db.query(`UPDATE "Message" SET status = 'DISCARDED' WHERE id = $1`, [id]))).rejects.toThrow(
      /não pode mudar de estado/,
    );
    // Leitor não cria mensagem nem follow-up.
    await expect(
      asUser(viewerA, (db) =>
        db.query(`INSERT INTO "FollowUp" (id, "organizationId", "leadId", "dueAt", "createdBy") VALUES (gen_random_uuid(), $1, $2, now(), $3)`, [
          orgA,
          leadA,
          viewerA,
        ]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });
});

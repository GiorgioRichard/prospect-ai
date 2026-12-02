/** RLS e funções dos convites (E19, ADR-014) com a role app_user, em dois workspaces. */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadTestDatabaseEnv, resetTestDatabase } from "./testing.js";

const env = loadTestDatabaseEnv();
const owner = new pg.Client({ connectionString: env.ownerUrl });
const app = new pg.Client({ connectionString: env.appUrl });

const orgA = randomUUID();
const orgB = randomUUID();
const ownerA = randomUUID();
const adminA = randomUUID();
const memberA = randomUUID();
const ownerB = randomUUID();
const invitee = randomUUID();

const newToken = () => randomBytes(32).toString("base64url");
const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");

async function asUser<T>(userId: string | null, fn: (db: pg.Client) => Promise<T>): Promise<T> {
  await app.query("BEGIN");
  try {
    if (userId) await app.query("SELECT set_config('app.user_id', $1, true)", [userId]);
    return await fn(app);
  } finally {
    await app.query("ROLLBACK");
  }
}

const insertInvite = (
  db: pg.Client,
  org: string,
  by: string,
  email: string,
  role = "MEMBER",
  tokenHash = hashOf(newToken()),
  expiresIn = "7 days",
) =>
  db.query(
    `INSERT INTO "Invitation" (id, "organizationId", email, role, "tokenHash", "invitedBy", "expiresAt")
     VALUES (gen_random_uuid(), $1, $2, $3::"Role", $4, $5, now() + $6::interval) RETURNING id`,
    [org, email, role, tokenHash, by, expiresIn],
  );

const expectRlsError = (p: Promise<unknown>) => expect(p).rejects.toMatchObject({ code: "42501" });

beforeAll(async () => {
  await resetTestDatabase(env.ownerUrl);
  await owner.connect();
  await app.connect();
  await owner.query(`INSERT INTO "Organization" (id, name) VALUES ($1, 'A'), ($2, 'B')`, [orgA, orgB]);
  await owner.query(
    `INSERT INTO "Membership" ("organizationId", "userId", role)
     VALUES ($1, $3, 'OWNER'), ($1, $4, 'ADMIN'), ($1, $5, 'MEMBER'), ($2, $6, 'OWNER')`,
    [orgA, orgB, ownerA, adminA, memberA, ownerB],
  );
  await insertInvite(owner, orgB, ownerB, "segredo-b@example.test");
});

afterAll(async () => {
  await app.end();
  await owner.end();
});

describe("RLS de Invitation", () => {
  it("OWNER e ADMIN de A criam e leem só convites de A", async () => {
    for (const actor of [ownerA, adminA]) {
      await asUser(actor, async (db) => {
        await insertInvite(db, orgA, actor, "nova@example.test");
        const res = await db.query(`SELECT "organizationId" FROM "Invitation"`);
        expect(res.rows.map((r) => r.organizationId)).toEqual([orgA]);
      });
    }
  });

  it("A não cria, não vê e não revoga convites de B", async () => {
    await asUser(ownerA, async (db) => {
      await expectRlsError(insertInvite(db, orgB, ownerA, "x@example.test"));
    });
    await asUser(ownerA, async (db) => {
      const upd = await db.query(
        `UPDATE "Invitation" SET "revokedAt" = now(), "revokedBy" = $2 WHERE "organizationId" = $1`,
        [orgB, ownerA],
      );
      expect(upd.rowCount).toBe(0);
    });
  });

  it("MEMBER não lê nem cria convites", async () => {
    await asUser(memberA, async (db) => {
      await expectRlsError(insertInvite(db, orgA, memberA, "m@example.test"));
    });
    await asUser(memberA, async (db) => {
      expect((await db.query(`SELECT 1 FROM "Invitation"`)).rowCount).toBe(0);
    });
  });

  it("ADMIN não convida OWNER; OWNER convida", async () => {
    await asUser(adminA, async (db) => {
      await expectRlsError(insertInvite(db, orgA, adminA, "dono@example.test", "OWNER"));
    });
    await asUser(ownerA, async (db) => {
      await insertInvite(db, orgA, ownerA, "dono@example.test", "OWNER");
    });
  });

  it("autoria obrigatória e sem apagar pela app", async () => {
    await asUser(adminA, async (db) => {
      await expectRlsError(insertInvite(db, orgA, ownerA, "autor@example.test"));
    });
    await asUser(ownerA, async (db) => {
      await expect(db.query(`DELETE FROM "Invitation"`)).rejects.toMatchObject({ code: "42501" });
    });
  });

  it("um pendente por e-mail e workspace; e-mail precisa estar normalizado", async () => {
    await asUser(ownerA, async (db) => {
      await insertInvite(db, orgA, ownerA, "dup@example.test");
      await expect(insertInvite(db, orgA, ownerA, "dup@example.test")).rejects.toMatchObject({
        code: "23505",
      });
    });
    await asUser(ownerA, async (db) => {
      await expect(insertInvite(db, orgA, ownerA, "Maiusc@Example.test")).rejects.toMatchObject({
        code: "23514",
      });
    });
  });
});

describe("prévia e aceite", () => {
  it("prévia só de convite pendente e no prazo, sem contexto de usuário", async () => {
    const token = newToken();
    await insertInvite(owner, orgA, ownerA, "previa@example.test", "VIEWER", hashOf(token));
    const expired = newToken();
    await owner.query(
      `INSERT INTO "Invitation" (id, "organizationId", email, role, "tokenHash", "invitedBy", "createdAt", "expiresAt")
       VALUES (gen_random_uuid(), $1, 'velho@example.test', 'MEMBER', $2, $3, now() - interval '8 days', now() - interval '1 day')`,
      [orgA, hashOf(expired), ownerA],
    );
    await asUser(null, async (db) => {
      const ok = await db.query(`SELECT * FROM app.preview_invitation($1)`, [hashOf(token)]);
      expect(ok.rows).toEqual([
        expect.objectContaining({ workspace_name: "A", email: "previa@example.test", role: "VIEWER" }),
      ]);
      expect((await db.query(`SELECT * FROM app.preview_invitation($1)`, [hashOf(expired)])).rowCount).toBe(0);
      expect((await db.query(`SELECT * FROM app.preview_invitation('nao-hex')`)).rowCount).toBe(0);
    });
  });

  it("aceite exige o mesmo e-mail, cria a Membership e é de uso único", async () => {
    const token = newToken();
    await insertInvite(owner, orgA, ownerA, "aceite@example.test", "ADMIN", hashOf(token));
    await asUser(invitee, async (db) => {
      const wrong = await db.query(`SELECT * FROM app.accept_invitation($1, $2)`, [
        hashOf(token),
        "outro@example.test",
      ]);
      expect(wrong.rows[0]).toMatchObject({ outcome: "EMAIL_MISMATCH", organization_id: null });
    });
    await app.query("BEGIN");
    await app.query("SELECT set_config('app.user_id', $1, true)", [invitee]);
    const ok = await app.query(`SELECT * FROM app.accept_invitation($1, $2)`, [hashOf(token), " Aceite@Example.test "]);
    await app.query("COMMIT");
    expect(ok.rows[0]).toMatchObject({ outcome: "ACCEPTED", organization_id: orgA, role: "ADMIN" });

    const member = await owner.query(
      `SELECT role FROM "Membership" WHERE "organizationId" = $1 AND "userId" = $2`,
      [orgA, invitee],
    );
    expect(member.rows).toEqual([{ role: "ADMIN" }]);

    await asUser(invitee, async (db) => {
      const again = await db.query(`SELECT * FROM app.accept_invitation($1, $2)`, [
        hashOf(token),
        "aceite@example.test",
      ]);
      expect(again.rows[0]).toMatchObject({ outcome: "NOT_FOUND" });
    });
  });

  it("convite revogado não pode ser aceito; aceite exige usuário", async () => {
    const token = newToken();
    await insertInvite(owner, orgA, ownerA, "revogado@example.test", "MEMBER", hashOf(token));
    await owner.query(
      `UPDATE "Invitation" SET "revokedAt" = now(), "revokedBy" = $2 WHERE "tokenHash" = $1`,
      [hashOf(token), ownerA],
    );
    await asUser(invitee, async (db) => {
      const res = await db.query(`SELECT * FROM app.accept_invitation($1, $2)`, [
        hashOf(token),
        "revogado@example.test",
      ]);
      expect(res.rows[0]).toMatchObject({ outcome: "NOT_FOUND" });
    });
    await asUser(null, async (db) => {
      await expectRlsError(db.query(`SELECT * FROM app.accept_invitation($1, $2)`, [hashOf(token), "x@y.z"]));
    });
  });

  it("quem já é membro consome o convite sem mudar de papel", async () => {
    const token = newToken();
    await insertInvite(owner, orgA, ownerA, "membro@example.test", "ADMIN", hashOf(token));
    await asUser(memberA, async (db) => {
      const res = await db.query(`SELECT * FROM app.accept_invitation($1, $2)`, [
        hashOf(token),
        "membro@example.test",
      ]);
      expect(res.rows[0]).toMatchObject({ outcome: "ALREADY_MEMBER", role: "MEMBER" });
    });
  });
});

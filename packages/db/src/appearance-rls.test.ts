/** RLS da aparência por workspace (E16, ADR-012) com a role app_user. */
import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadTestDatabaseEnv, resetTestDatabase } from "./testing.js";

const env = loadTestDatabaseEnv();
const owner = new pg.Client({ connectionString: env.ownerUrl });
const app = new pg.Client({ connectionString: env.appUrl });

const orgA = randomUUID();
const orgB = randomUUID();
const ownerA = randomUUID();
const memberA = randomUUID();
const ownerB = randomUUID();

const COLORS = ["#f6f6f4", "#c2410c", "#0e0f12", "#fb923c", "#16181d", "#c2410c"];

async function asUser<T>(userId: string, fn: (db: pg.Client) => Promise<T>): Promise<T> {
  await app.query("BEGIN");
  try {
    await app.query("SELECT set_config('app.user_id', $1, true)", [userId]);
    return await fn(app);
  } finally {
    await app.query("ROLLBACK");
  }
}

const upsert = (db: pg.Client, org: string, by: string, colors: string[] = COLORS) =>
  db.query(
    `INSERT INTO "WorkspaceAppearance" ("organizationId", "lightBackground", "lightPrimary", "darkBackground", "darkPrimary", "emailHeader", "emailAccent", "updatedBy")
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT ("organizationId") DO UPDATE SET "lightPrimary" = EXCLUDED."lightPrimary", "updatedBy" = EXCLUDED."updatedBy"`,
    [org, ...colors, by],
  );

beforeAll(async () => {
  await resetTestDatabase(env.ownerUrl);
  await owner.connect();
  await app.connect();
  await owner.query(`INSERT INTO "Organization" (id, name) VALUES ($1, 'A'), ($2, 'B')`, [
    orgA,
    orgB,
  ]);
  await owner.query(
    `INSERT INTO "Membership" ("organizationId", "userId", role) VALUES ($1, $3, 'OWNER'), ($1, $4, 'MEMBER'), ($2, $5, 'OWNER')`,
    [orgA, orgB, ownerA, memberA, ownerB],
  );
  await upsert(owner, orgB, ownerB);
});

afterAll(async () => {
  await app.end();
  await owner.end();
});

const expectRlsError = (p: Promise<unknown>) => expect(p).rejects.toMatchObject({ code: "42501" });

describe("RLS de WorkspaceAppearance", () => {
  it("dono de A grava e lê a aparência de A", async () => {
    await asUser(ownerA, async (db) => {
      await upsert(db, orgA, ownerA);
      const res = await db.query(`SELECT "organizationId" FROM "WorkspaceAppearance"`);
      expect(res.rows.map((r) => r.organizationId)).toEqual([orgA]);
    });
  });

  it("A não vê nem altera a aparência de B", async () => {
    await asUser(ownerA, async (db) => {
      expect(
        (await db.query(`SELECT 1 FROM "WorkspaceAppearance" WHERE "organizationId" = $1`, [orgB]))
          .rowCount,
      ).toBe(0);
      expect(
        (
          await db.query(
            `UPDATE "WorkspaceAppearance" SET "lightPrimary" = '#000000' WHERE "organizationId" = $1`,
            [orgB],
          )
        ).rowCount,
      ).toBe(0);
    });
    await asUser(ownerA, (db) => expectRlsError(upsert(db, orgB, ownerA)));
  });

  it("membro comum lê mas não grava", async () => {
    await owner.query(`DELETE FROM "WorkspaceAppearance" WHERE "organizationId" = $1`, [orgA]);
    await upsert(owner, orgA, ownerA);
    await asUser(memberA, async (db) => {
      expect((await db.query(`SELECT 1 FROM "WorkspaceAppearance"`)).rowCount).toBe(1);
      expect(
        (
          await db.query(
            `UPDATE "WorkspaceAppearance" SET "lightPrimary" = '#000000', "updatedBy" = $1`,
            [memberA],
          )
        ).rowCount,
      ).toBe(0);
    });
  });

  it("autoria precisa ser o usuário corrente", async () => {
    await asUser(ownerA, (db) =>
      expectRlsError(
        db.query(`UPDATE "WorkspaceAppearance" SET "updatedBy" = $1 WHERE "organizationId" = $2`, [
          memberA,
          orgA,
        ]),
      ),
    );
  });

  it("app_user não apaga a aparência", async () => {
    await asUser(ownerA, (db) => expectRlsError(db.query(`DELETE FROM "WorkspaceAppearance"`)));
  });

  it("banco recusa valor que não é #rrggbb", async () => {
    for (const bad of ["red", "#FFFFFF", "#000;}*{x:y", "#fff"]) {
      await asUser(ownerB, (db) =>
        expect(
          db.query(`UPDATE "WorkspaceAppearance" SET "lightPrimary" = $1, "updatedBy" = $2`, [
            bad,
            ownerB,
          ]),
        ).rejects.toMatchObject({ code: "23514" }),
      );
    }
  });
});

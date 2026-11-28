/** RLS de perfis comerciais (E03) com a role app_user. */
import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadTestDatabaseEnv, resetTestDatabase } from "./testing.js";

const env = loadTestDatabaseEnv();
const owner = new pg.Client({ connectionString: env.ownerUrl });
const app = new pg.Client({ connectionString: env.appUrl });

const CAMPINAS = 3509502;
const orgA = randomUUID();
const orgB = randomUUID();
const ownerA = randomUUID();
const memberA = randomUUID();
const ownerB = randomUUID();
const profileB = randomUUID();

async function asUser<T>(userId: string, fn: (db: pg.Client) => Promise<T>): Promise<T> {
  await app.query("BEGIN");
  try {
    await app.query("SELECT set_config('app.user_id', $1, true)", [userId]);
    return await fn(app);
  } finally {
    await app.query("ROLLBACK");
  }
}

const insertProfile = (db: pg.Client, org: string, by: string, name = "Perfil") =>
  db.query(
    `INSERT INTO "CommercialProfile" (id, "organizationId", name, services, niches, "createdBy", "updatedBy")
     VALUES ($1, $2, $3, '{WEBSITE}', '{LAW}', $4, $4)`,
    [randomUUID(), org, name, by],
  );

beforeAll(async () => {
  await resetTestDatabase(env.ownerUrl);
  await owner.connect();
  await app.connect();
  await owner.query(`INSERT INTO "Organization" (id, name) VALUES ($1, 'A'), ($2, 'B')`, [orgA, orgB]);
  await owner.query(
    `INSERT INTO "Membership" ("organizationId", "userId", role) VALUES ($1, $3, 'OWNER'), ($1, $4, 'MEMBER'), ($2, $5, 'OWNER')`,
    [orgA, orgB, ownerA, memberA, ownerB],
  );
  await owner.query(
    `INSERT INTO "CommercialProfile" (id, "organizationId", name, services, niches, "createdBy", "updatedBy")
     VALUES ($1, $2, 'Perfil B', '{SEO}', '{DENTISTRY}', $3, $3)`,
    [profileB, orgB, ownerB],
  );
  await owner.query(`INSERT INTO "ProfileRegion" ("organizationId", "profileId", "municipalityId") VALUES ($1, $2, $3)`, [
    orgB,
    profileB,
    CAMPINAS,
  ]);
});

afterAll(async () => {
  await app.end();
  await owner.end();
});

describe("RLS de perfis comerciais", () => {
  it("municípios são legíveis por qualquer usuário autenticado", async () => {
    await asUser(ownerA, async (db) => {
      const res = await db.query<{ name: string }>(`SELECT name FROM "Municipality" WHERE id = $1`, [CAMPINAS]);
      expect(res.rows[0]?.name).toBe("Campinas");
      expect((await db.query(`SELECT count(*)::int AS n FROM "Municipality"`)).rows[0].n).toBeGreaterThan(5500);
    });
  });

  it("app_user não altera a tabela de municípios", async () => {
    await asUser(ownerA, (db) =>
      expect(db.query(`UPDATE "Municipality" SET name = 'x' WHERE id = $1`, [CAMPINAS])).rejects.toMatchObject({
        code: "42501",
      }),
    );
  });

  it("A não vê nem altera perfis e regiões de B", async () => {
    await asUser(ownerA, async (db) => {
      expect((await db.query(`SELECT id FROM "CommercialProfile"`)).rowCount).toBe(0);
      expect((await db.query(`SELECT 1 FROM "ProfileRegion"`)).rowCount).toBe(0);
      expect((await db.query(`UPDATE "CommercialProfile" SET name = 'x' WHERE id = $1`, [profileB])).rowCount).toBe(0);
      expect((await db.query(`DELETE FROM "ProfileRegion" WHERE "profileId" = $1`, [profileB])).rowCount).toBe(0);
    });
    await asUser(ownerA, (db) =>
      expect(
        db.query(`INSERT INTO "ProfileRegion" ("organizationId", "profileId", "municipalityId") VALUES ($1, $2, $3)`, [
          orgB,
          profileB,
          3550308,
        ]),
      ).rejects.toMatchObject({ code: "42501" }),
    );
  });

  it("OWNER cria perfil; MEMBER não", async () => {
    await asUser(ownerA, async (db) => {
      expect((await insertProfile(db, orgA, ownerA)).rowCount).toBe(1);
    });
    await asUser(memberA, (db) => expect(insertProfile(db, orgA, memberA)).rejects.toMatchObject({ code: "42501" }));
  });

  it("restrições: listas não vazias e nome único por workspace", async () => {
    await asUser(ownerA, (db) =>
      expect(
        db.query(
          `INSERT INTO "CommercialProfile" (id, "organizationId", name, services, niches, "createdBy", "updatedBy")
           VALUES ($1, $2, 'Vazio', '{}', '{LAW}', $3, $3)`,
          [randomUUID(), orgA, ownerA],
        ),
      ).rejects.toMatchObject({ code: "23514" }),
    );
    await asUser(ownerA, async (db) => {
      await insertProfile(db, orgA, ownerA, "Duplicado");
      await expect(insertProfile(db, orgA, ownerA, "Duplicado")).rejects.toMatchObject({ code: "23505" });
    });
  });
});

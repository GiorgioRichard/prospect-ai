import { randomUUID } from "node:crypto";
import { loadTestDatabaseEnv } from "@prospect-ai/db/testing";
import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { activitySchema, apiErrorSchema, workspaceSchema } from "@prospect-ai/contracts";
import { lastWeekStarts } from "@prospect-ai/domain";
import { createTestHarness, type TestHarness } from "./testing/harness.js";

let h: TestHarness;
const owner = new pg.Client({ connectionString: loadTestDatabaseEnv().ownerUrl });
const ownerA = randomUUID();
const viewerA = randomUUID();
const ownerB = randomUUID();
let wsA: string;
let wsB: string;

async function call(method: "get" | "post" | "patch", path: string, userId: string, body?: object) {
  const req = request(h.app)[method](path).set("Authorization", `Bearer ${await h.token(userId)}`);
  return body === undefined ? req : req.send(body);
}

async function lead(ws: string, name: string, createdAt?: Date) {
  const id = randomUUID();
  await owner.query(
    `INSERT INTO "Lead" (id, "organizationId", name, "nameNormalized", "createdAt") VALUES ($1, $2, $3, lower($3), $4)`,
    [id, ws, name, createdAt ?? new Date()],
  );
  return id;
}

async function moveTo(ws: string, leadId: string, userId: string, stage: string) {
  const current = await owner.query<{ version: number }>(`SELECT version FROM "Lead" WHERE id = $1`, [leadId]);
  const res = await call("patch", `/v1/workspaces/${ws}/leads/${leadId}/stage`, userId, {
    stage,
    expectedVersion: current.rows[0]?.version ?? 0,
  });
  expect(res.status).toBe(200);
}

beforeAll(async () => {
  h = await createTestHarness();
  await owner.connect();
  wsA = workspaceSchema.parse((await call("post", "/v1/workspaces", ownerA, { name: "A" })).body).id;
  wsB = workspaceSchema.parse((await call("post", "/v1/workspaces", ownerB, { name: "B" })).body).id;
  expect((await call("post", `/v1/workspaces/${wsA}/members`, ownerA, { userId: viewerA, role: "VIEWER" })).status).toBe(201);
});

afterAll(async () => {
  await owner.end();
  await h.close();
});

describe("GET /activity", () => {
  it("conta leads criados e leads distintos por etapa na semana, com zero nas semanas vazias", async () => {
    const twoWeeksAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    const old = await lead(wsA, "Antiga", twoWeeksAgo);
    const a = await lead(wsA, "Clínica A");
    await lead(wsA, "Clínica B");
    await moveTo(wsA, a, ownerA, "CONTACTED");
    await moveTo(wsA, a, ownerA, "REPLIED");
    await moveTo(wsA, a, ownerA, "CONTACTED"); // volta: o mesmo lead conta uma vez
    await moveTo(wsA, old, ownerA, "WON");
    // Outro workspace não aparece (RLS + filtro).
    await moveTo(wsB, await lead(wsB, "De B"), ownerB, "CONTACTED");

    const res = await call("get", `/v1/workspaces/${wsA}/activity?weeks=4`, viewerA);
    expect(res.status).toBe(200);
    const { weeks } = activitySchema.parse(res.body);
    expect(weeks.map((w) => w.start)).toEqual(lastWeekStarts(new Date(), 4));
    const current = weeks.at(-1);
    expect(current).toMatchObject({ newLeads: 2, contacted: 1, replied: 1, won: 1 });
    const total = weeks.reduce((n, w) => n + w.newLeads, 0);
    expect(total).toBe(3);
  });

  it("padrão de 8 semanas e valida o intervalo", async () => {
    const res = await call("get", `/v1/workspaces/${wsA}/activity`, ownerA);
    expect(activitySchema.parse(res.body).weeks).toHaveLength(8);
    const bad = await call("get", `/v1/workspaces/${wsA}/activity?weeks=100`, ownerA);
    expect(bad.status).toBe(422);
  });

  it("quem não é membro não vê a atividade de outro workspace", async () => {
    const res = await call("get", `/v1/workspaces/${wsA}/activity`, ownerB);
    expect(res.status).toBe(404);
    expect(apiErrorSchema.parse(res.body).code).toBe("NOT_FOUND");
  });
});

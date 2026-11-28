import { randomUUID } from "node:crypto";
import { loadTestDatabaseEnv } from "@prospect-ai/db/testing";
import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  apiErrorSchema,
  leadEventSchema,
  leadSchema,
  pageSchema,
  pipelineSchema,
  workspaceSchema,
  type Role,
} from "@prospect-ai/contracts";
import { createTestHarness, type TestHarness } from "./testing/harness.js";

let h: TestHarness;
const owner = new pg.Client({ connectionString: loadTestDatabaseEnv().ownerUrl });
const ownerA = randomUUID();
const memberA = randomUUID();
const viewerA = randomUUID();
const ownerB = randomUUID();
let wsA: string;
let wsB: string;

async function call(method: "get" | "post" | "patch", path: string, userId: string, body?: object) {
  const req = request(h.app)[method](path).set("Authorization", `Bearer ${await h.token(userId)}`);
  return body === undefined ? req : req.send(body);
}
const code = (res: request.Response) => apiErrorSchema.parse(res.body).code;
const move = (leadId: string, userId: string, body: object, ws = wsA) => call("patch", `/v1/workspaces/${ws}/leads/${leadId}/stage`, userId, body);
const events = async (leadId: string) =>
  pageSchema(leadEventSchema).parse((await call("get", `/v1/workspaces/${wsA}/leads/${leadId}/events`, viewerA)).body).items;

async function lead(name: string) {
  const id = randomUUID();
  await owner.query(`INSERT INTO "Lead" (id, "organizationId", name, "nameNormalized") VALUES ($1, $2, $3, lower($3))`, [id, wsA, name]);
  return id;
}

async function addMember(userId: string, role: Role) {
  expect((await call("post", `/v1/workspaces/${wsA}/members`, ownerA, { userId, role })).status).toBe(201);
}

beforeAll(async () => {
  h = await createTestHarness();
  await owner.connect();
  wsA = workspaceSchema.parse((await call("post", "/v1/workspaces", ownerA, { name: "A" })).body).id;
  wsB = workspaceSchema.parse((await call("post", "/v1/workspaces", ownerB, { name: "B" })).body).id;
  await addMember(memberA, "MEMBER");
  await addMember(viewerA, "VIEWER");
});

afterAll(async () => {
  await owner.end();
  await h.close();
});

describe("PATCH /leads/:id/stage", () => {
  it("muda a etapa, incrementa a versão e registra autor, data, de/para e nota", async () => {
    const id = await lead("Mover");
    const res = await move(id, memberA, { stage: "CONTACTED", expectedVersion: 0, note: "Liguei" });
    expect(res.status).toBe(200);
    expect(leadSchema.parse(res.body)).toMatchObject({ stage: "CONTACTED", version: 1 });

    const [event] = await events(id);
    expect(event).toMatchObject({
      type: "STAGE_CHANGED",
      actorId: memberA,
      payload: { from: "NEW", to: "CONTACTED", lostReason: null, note: "Liguei" },
    });
    expect(Date.now() - new Date(event?.createdAt ?? 0).getTime()).toBeLessThan(60_000);
  });

  it("concorrência: duas mudanças com a mesma versão, só uma vence e a outra recebe 409", async () => {
    const id = await lead("Disputa");
    const [a, b] = await Promise.all([
      move(id, memberA, { stage: "REPLIED", expectedVersion: 0 }),
      move(id, ownerA, { stage: "LOST", expectedVersion: 0, lostReason: "NO_RESPONSE" }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const loser = a.status === 409 ? a : b;
    expect(code(loser)).toBe("CONFLICT");
    expect(await events(id)).toHaveLength(1);
    const final = await owner.query(`SELECT stage, version FROM "Lead" WHERE id = $1`, [id]);
    expect(final.rows[0].version).toBe(1);
  });

  it("versão desatualizada recebe 409; mesma etapa e Perdido sem motivo recebem 422", async () => {
    const id = await lead("Regras");
    await move(id, memberA, { stage: "CONTACTED", expectedVersion: 0 });
    expect((await move(id, memberA, { stage: "REPLIED", expectedVersion: 0 })).status).toBe(409);
    expect((await move(id, memberA, { stage: "CONTACTED", expectedVersion: 1 })).status).toBe(422);
    expect((await move(id, memberA, { stage: "LOST", expectedVersion: 1 })).status).toBe(422);
    expect((await move(id, memberA, { stage: "LOST", expectedVersion: 1, lostReason: "OTHER" })).status).toBe(422);
    const lost = await move(id, memberA, { stage: "LOST", expectedVersion: 1, lostReason: "NO_BUDGET" });
    expect(leadSchema.parse(lost.body).stage).toBe("LOST");
    // Reabrir também fica no histórico.
    expect((await move(id, ownerA, { stage: "CONTACTED", expectedVersion: 2, note: "Voltou a responder" })).status).toBe(200);
    expect((await events(id)).map((e) => (e.type === "STAGE_CHANGED" ? `${e.payload.from}>${e.payload.to}` : e.type))).toEqual([
      "LOST>CONTACTED",
      "CONTACTED>LOST",
      "NEW>CONTACTED",
    ]);
  });

  it("VIEWER 403; outro workspace 404", async () => {
    const id = await lead("RBAC");
    const viewer = await move(id, viewerA, { stage: "CONTACTED", expectedVersion: 0 });
    expect([viewer.status, code(viewer)]).toEqual([403, "FORBIDDEN"]);
    expect((await move(id, ownerB, { stage: "CONTACTED", expectedVersion: 0 }, wsB)).status).toBe(404);
    expect((await move(id, ownerB, { stage: "CONTACTED", expectedVersion: 0 })).status).toBe(404);
  });
});

describe("anotações, histórico e quadro", () => {
  it("anotação entra no histórico; leitor não anota", async () => {
    const id = await lead("Notas");
    const res = await call("post", `/v1/workspaces/${wsA}/leads/${id}/notes`, memberA, { text: "Prefere WhatsApp" });
    expect(res.status).toBe(201);
    expect(leadEventSchema.parse(res.body)).toMatchObject({ type: "NOTE", actorId: memberA, payload: { text: "Prefere WhatsApp" } });
    expect((await call("post", `/v1/workspaces/${wsA}/leads/${id}/notes`, viewerA, { text: "x" })).status).toBe(403);
    expect((await call("post", `/v1/workspaces/${wsA}/leads/${id}/notes`, memberA, { text: "  " })).status).toBe(422);
    expect((await call("get", `/v1/workspaces/${wsB}/leads/${id}/events`, ownerB)).status).toBe(404);
  });

  it("quadro traz contagem por etapa e cartões com versão e data na etapa", async () => {
    await owner.query(`DELETE FROM "Lead" WHERE "organizationId" = $1`, [wsA]);
    const a = await lead("A");
    await lead("B");
    await move(a, memberA, { stage: "INTERESTED", expectedVersion: 0 });

    const board = pipelineSchema.parse((await call("get", `/v1/workspaces/${wsA}/pipeline`, viewerA)).body);
    expect(board.columns.map((c) => c.stage)).toEqual(["NEW", "CONTACTED", "REPLIED", "INTERESTED", "PREVIEW_SENT", "NEGOTIATING", "WON", "LOST"]);
    expect(board.columns.find((c) => c.stage === "NEW")?.count).toBe(1);
    const interested = board.columns.find((c) => c.stage === "INTERESTED");
    expect(interested?.items).toMatchObject([{ id: a, version: 1, stage: "INTERESTED" }]);

    const other = pipelineSchema.parse((await call("get", `/v1/workspaces/${wsB}/pipeline`, ownerB)).body);
    expect(other.columns.every((c) => c.count === 0)).toBe(true);
  });
});

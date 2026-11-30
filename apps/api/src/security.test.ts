import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiErrorSchema, workspaceSchema } from "@prospect-ai/contracts";
import { createTestHarness, type TestHarness } from "./testing/harness.js";

let h: TestHarness;
const alice = randomUUID();
const bob = randomUUID();
let ws: string;

const get = async (path: string, userId: string) =>
  request(h.app).get(path).set("Authorization", `Bearer ${await h.token(userId)}`);

beforeAll(async () => {
  h = await createTestHarness({
    rateLimits: {
      public: { max: 3, windowMs: 60_000 },
      read: { max: 5, windowMs: 60_000 },
      write: { max: 2, windowMs: 60_000 },
    },
  });
  const res = await request(h.app)
    .post("/v1/workspaces")
    .set("Authorization", `Bearer ${await h.token(alice)}`)
    .send({ name: "Seg" });
  ws = workspaceSchema.parse(res.body).id;
});

afterAll(async () => {
  await h.close();
});

describe("cabeçalhos de segurança", () => {
  it("API autenticada: sem cache, sem embutir, sem sniffing", async () => {
    const res = await get(`/v1/workspaces/${ws}`, alice);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["content-security-policy"]).toBe("default-src 'none'; frame-ancestors 'none'");
    expect(res.headers["cross-origin-resource-policy"]).toBe("same-site");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });
});

describe("limite de requisições", () => {
  it("escritas por usuário: 429 com Retry-After e envelope de erro, sem afetar outro usuário", async () => {
    // A criação do workspace no beforeAll já consumiu 1 escrita de alice.
    const create = async (userId: string) =>
      request(h.app).post("/v1/workspaces").set("Authorization", `Bearer ${await h.token(userId)}`).send({ name: "X" });
    expect((await create(alice)).status).toBe(201);
    const blocked = await create(alice);
    expect(blocked.status).toBe(429);
    expect(apiErrorSchema.parse(blocked.body).code).toBe("QUOTA_EXCEEDED");
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
    expect(blocked.headers["ratelimit-remaining"]).toBe("0");
    expect((await create(bob)).status).toBe(201);
  });

  it("leituras têm contador próprio", async () => {
    const statuses: number[] = [];
    const reader = randomUUID();
    for (let i = 0; i < 6; i++) statuses.push((await get("/v1/workspaces", reader)).status);
    expect(statuses.slice(0, 5).every((s) => s === 200)).toBe(true);
    expect(statuses[5]).toBe(429);
  });

  it("link público: limite por link, sem autenticação", async () => {
    const token = "A".repeat(43);
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await request(h.app).get(`/public/reports/${token}`)).status);
    expect(statuses).toEqual([404, 404, 404, 429]);
    // Outro link tem contador próprio.
    expect((await request(h.app).get(`/public/reports/${"B".repeat(43)}`)).status).toBe(404);
  });

  it("sem token não consome cota de ninguém (401 antes do limite)", async () => {
    const res = await request(h.app).get(`/v1/workspaces/${ws}`);
    expect(res.status).toBe(401);
  });
});

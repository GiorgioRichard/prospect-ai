import { randomUUID } from "node:crypto";
import { loadTestDatabaseEnv } from "@prospect-ai/db/testing";
import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiErrorSchema, jobSchema, leadDetailSchema, pageSchema, workspaceSchema, type Role } from "@prospect-ai/contracts";
import { createTestHarness, type TestHarness } from "./testing/harness.js";

let h: TestHarness;
const owner = new pg.Client({ connectionString: loadTestDatabaseEnv().ownerUrl });
const ownerA = randomUUID();
const memberA = randomUUID();
const viewerA = randomUUID();
const ownerB = randomUUID();
let wsA: string;
let wsB: string;

async function call(method: "get" | "post", path: string, userId: string, body?: object, key?: string) {
  let req = request(h.app)[method](path).set("Authorization", `Bearer ${await h.token(userId)}`);
  if (key) req = req.set("Idempotency-Key", key);
  return body === undefined ? req : req.send(body);
}
const code = (res: request.Response) => apiErrorSchema.parse(res.body).code;
const newKey = () => `aud-${randomUUID()}`;

async function lead(ws: string, name: string, website: string | null) {
  const id = randomUUID();
  await owner.query(`INSERT INTO "Lead" (id, "organizationId", name, "nameNormalized", website) VALUES ($1, $2, $3, lower($3), $4)`, [
    id,
    ws,
    name,
    website,
  ]);
  return id;
}

async function evidence(ws: string, leadId: string, signal: string, value: object, daysAgo: number) {
  await owner.query(
    `INSERT INTO "Evidence" (id, "organizationId", "leadId", "signalCode", "observedValue", status, "methodologyVersion", "observedAt")
     VALUES ($1, $2, $3, $4, $5, 'DETECTED', 'audit-http-v1', now() - make_interval(days => $6))`,
    [randomUUID(), ws, leadId, signal, value, daysAgo],
  );
}

async function cancelActive(ws: string) {
  const jobs = pageSchema(jobSchema).parse((await call("get", `/v1/workspaces/${ws}/jobs`, ownerA)).body);
  for (const job of jobs.items.filter((j) => j.status === "QUEUED")) {
    await call("post", `/v1/workspaces/${ws}/jobs/${job.id}/cancel`, ownerA);
  }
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

describe("POST /leads/:leadId/audits", () => {
  it("MEMBER cria job AUDIT; mesma chave devolve o mesmo job", async () => {
    const id = await lead(wsA, "Com site", "https://site.com.br");
    const key = newKey();
    const res = await call("post", `/v1/workspaces/${wsA}/leads/${id}/audits`, memberA, {}, key);
    expect(res.status).toBe(202);
    const job = jobSchema.parse(res.body);
    expect(job).toMatchObject({ type: "AUDIT", status: "QUEUED", payload: { leadIds: [id] } });
    const again = await call("post", `/v1/workspaces/${wsA}/leads/${id}/audits`, memberA, {}, key);
    expect(jobSchema.parse(again.body).id).toBe(job.id);
    await cancelActive(wsA);
  });

  it("valida chave, lead sem site, lead inexistente, papel e tenant", async () => {
    const noSite = await lead(wsA, "Sem site", null);
    const withSite = await lead(wsA, "Outro", "outro.com.br");
    expect(code(await call("post", `/v1/workspaces/${wsA}/leads/${withSite}/audits`, ownerA, {}))).toBe("INVALID_INPUT");
    expect(code(await call("post", `/v1/workspaces/${wsA}/leads/${noSite}/audits`, ownerA, {}, newKey()))).toBe("INVALID_INPUT");
    expect((await call("post", `/v1/workspaces/${wsA}/leads/${randomUUID()}/audits`, ownerA, {}, newKey())).status).toBe(404);
    expect(code(await call("post", `/v1/workspaces/${wsA}/leads/${withSite}/audits`, viewerA, {}, newKey()))).toBe("FORBIDDEN");
    expect((await call("post", `/v1/workspaces/${wsA}/leads/${withSite}/audits`, ownerB, {}, newKey())).status).toBe(404);
    expect((await call("post", `/v1/workspaces/${wsB}/leads/${withSite}/audits`, ownerB, {}, newKey())).status).toBe(404);
  });
});

describe("POST /audits (lote)", () => {
  it("seleciona leads com site não auditados nos últimos 7 dias, respeitando o limite", async () => {
    const ws = workspaceSchema.parse((await call("post", "/v1/workspaces", ownerA, { name: "Lote" })).body).id;
    const fresh = await lead(ws, "Auditado ontem", "a.com.br");
    await evidence(ws, fresh, "HTTPS_VALID", { valid: true }, 1);
    const old = await lead(ws, "Auditado há 10 dias", "b.com.br");
    await evidence(ws, old, "HTTPS_VALID", { valid: true }, 10);
    const never = await lead(ws, "Nunca auditado", "c.com.br");
    await lead(ws, "Sem site", null);

    const res = await call("post", `/v1/workspaces/${ws}/audits`, ownerA, { limit: 50 }, newKey());
    expect(res.status).toBe(202);
    const job = jobSchema.parse(res.body);
    expect(job.type === "AUDIT" && [...job.payload.leadIds].sort()).toEqual([old, never].sort());
    await cancelActive(ws);

    const limited = jobSchema.parse((await call("post", `/v1/workspaces/${ws}/audits`, ownerA, { limit: 1 }, newKey())).body);
    expect(limited.type === "AUDIT" && limited.payload.leadIds).toHaveLength(1);
    await cancelActive(ws);
  });

  it("sem leads pendentes retorna 422; limite acima de 200 também", async () => {
    const ws = workspaceSchema.parse((await call("post", "/v1/workspaces", ownerA, { name: "Vazio" })).body).id;
    expect(code(await call("post", `/v1/workspaces/${ws}/audits`, ownerA, {}, newKey()))).toBe("INVALID_INPUT");
    expect(code(await call("post", `/v1/workspaces/${ws}/audits`, ownerA, { limit: 201 }, newKey()))).toBe("INVALID_INPUT");
  });
});

describe("GET /leads/:leadId", () => {
  it("traz a evidência mais recente de cada sinal e a data da última auditoria", async () => {
    const id = await lead(wsA, "Detalhe", "detalhe.com.br");
    await evidence(wsA, id, "HTTPS_VALID", { valid: false }, 5);
    await evidence(wsA, id, "HTTPS_VALID", { valid: true }, 1);
    await evidence(wsA, id, "MOBILE_VIEWPORT", { present: false }, 3);

    const detail = leadDetailSchema.parse((await call("get", `/v1/workspaces/${wsA}/leads/${id}`, viewerA)).body);
    expect(detail.name).toBe("Detalhe");
    expect(detail.evidences.map((e) => [e.signalCode, e.observedValue])).toEqual([
      ["HTTPS_VALID", { valid: true }],
      ["MOBILE_VIEWPORT", { present: false }],
    ]);
    expect(detail.lastAuditAt).not.toBeNull();
  });

  it("outro tenant e lead inexistente: 404", async () => {
    const id = await lead(wsA, "Privado", null);
    expect((await call("get", `/v1/workspaces/${wsA}/leads/${id}`, ownerB)).status).toBe(404);
    expect((await call("get", `/v1/workspaces/${wsB}/leads/${id}`, ownerB)).status).toBe(404);
    expect((await call("get", `/v1/workspaces/${wsA}/leads/${randomUUID()}`, ownerA)).status).toBe(404);
  });
});

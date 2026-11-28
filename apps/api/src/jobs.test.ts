import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  apiErrorSchema,
  jobSchema,
  leadSchema,
  pageSchema,
  workspaceSchema,
  type Role,
} from "@prospect-ai/contracts";
import { createTestHarness, type TestHarness } from "./testing/harness.js";

const CAMPINAS = 3509502;
const SAO_PAULO = 3550308;

let h: TestHarness;
const ownerA = randomUUID();
const memberA = randomUUID();
const viewerA = randomUUID();
const ownerB = randomUUID();
let wsA: string;
let wsB: string;

async function call(
  method: "get" | "post",
  path: string,
  userId: string,
  body?: object,
  headers: Record<string, string> = {},
) {
  let req = request(h.app)[method](path).set("Authorization", `Bearer ${await h.token(userId)}`);
  for (const [k, v] of Object.entries(headers)) req = req.set(k, v);
  return body === undefined ? req : req.send(body);
}

const code = (res: request.Response) => apiErrorSchema.parse(res.body).code;
const key = () => `teste-${randomUUID()}`;
const search = (ws: string, user: string, body: object, idempotencyKey = key()) =>
  call("post", `/v1/workspaces/${ws}/search-jobs`, user, body, { "Idempotency-Key": idempotencyKey });

async function addMember(userId: string, role: Role) {
  expect((await call("post", `/v1/workspaces/${wsA}/members`, ownerA, { userId, role })).status).toBe(201);
}

async function cancelActive(ws: string, user: string) {
  const jobs = pageSchema(jobSchema).parse((await call("get", `/v1/workspaces/${ws}/jobs`, user)).body);
  for (const job of jobs.items.filter((j) => j.status === "QUEUED" || j.status === "RUNNING")) {
    await call("post", `/v1/workspaces/${ws}/jobs/${job.id}/cancel`, user);
  }
}

beforeAll(async () => {
  h = await createTestHarness();
  wsA = workspaceSchema.parse((await call("post", "/v1/workspaces", ownerA, { name: "A" })).body).id;
  wsB = workspaceSchema.parse((await call("post", "/v1/workspaces", ownerB, { name: "B" })).body).id;
  await addMember(memberA, "MEMBER");
  await addMember(viewerA, "VIEWER");
});

afterAll(async () => {
  await h.close();
});

describe("POST /search-jobs", () => {
  const body = { municipalityIds: [CAMPINAS, SAO_PAULO], niches: ["DENTISTRY"] };

  it("cria job na fila (202) com limite padrão", async () => {
    const res = await search(wsA, memberA, body);
    expect(res.status).toBe(202);
    const job = jobSchema.parse(res.body);
    expect(job).toMatchObject({ status: "QUEUED", type: "OSM_SEARCH", attempts: 0, result: null });
    expect(job.type === "OSM_SEARCH" && job.payload.limit).toBe(200);
    await cancelActive(wsA, ownerA);
  });

  it("mesma chave e mesmo conteúdo devolve o mesmo job, inclusive com listas em outra ordem", async () => {
    const k = key();
    const first = jobSchema.parse((await search(wsA, ownerA, body, k)).body);
    const again = await search(wsA, ownerA, { ...body, municipalityIds: [SAO_PAULO, CAMPINAS] }, k);
    expect(again.status).toBe(202);
    expect(jobSchema.parse(again.body).id).toBe(first.id);
    await cancelActive(wsA, ownerA);
  });

  it("mesma chave com outro conteúdo retorna 409", async () => {
    const k = key();
    await search(wsA, ownerA, body, k);
    await cancelActive(wsA, ownerA);
    expect(code(await search(wsA, ownerA, { ...body, niches: ["LAW"] }, k))).toBe("CONFLICT");
  });

  it("apenas um job ativo por workspace (409)", async () => {
    expect((await search(wsA, ownerA, body)).status).toBe(202);
    const second = await search(wsA, ownerA, { ...body, niches: ["LAW"] });
    expect(code(second)).toBe("CONFLICT");
    expect(apiErrorSchema.parse(second.body).message).toMatch(/em andamento/);
    await cancelActive(wsA, ownerA);
  });

  it("valida chave, corpo, limite e cidades", async () => {
    const noKey = await call("post", `/v1/workspaces/${wsA}/search-jobs`, ownerA, body);
    expect(code(noKey)).toBe("INVALID_INPUT");
    expect(code(await search(wsA, ownerA, body, "curta"))).toBe("INVALID_INPUT");
    expect(code(await search(wsA, ownerA, { ...body, limit: 1001 }))).toBe("INVALID_INPUT");
    expect(code(await search(wsA, ownerA, { ...body, niches: ["TATTOO"] }))).toBe("INVALID_INPUT");
    expect(code(await search(wsA, ownerA, { ...body, municipalityIds: [9999999] }))).toBe("INVALID_INPUT");
  });

  it("VIEWER não inicia busca; outro tenant recebe 404", async () => {
    expect(code(await search(wsA, viewerA, body))).toBe("FORBIDDEN");
    expect((await search(wsA, ownerB, body)).status).toBe(404);
  });
});

describe("jobs: consulta e cancelamento", () => {
  it("lista e detalha jobs do workspace; outro tenant não vê", async () => {
    const created = jobSchema.parse((await search(wsA, ownerA, { municipalityIds: [CAMPINAS], niches: ["LAW"] })).body);
    const list = pageSchema(jobSchema).parse((await call("get", `/v1/workspaces/${wsA}/jobs?limit=2`, viewerA)).body);
    expect(list.items[0]?.id).toBe(created.id);
    expect((await call("get", `/v1/workspaces/${wsA}/jobs/${created.id}`, viewerA)).status).toBe(200);
    expect((await call("get", `/v1/workspaces/${wsA}/jobs/${created.id}`, ownerB)).status).toBe(404);
    expect((await call("get", `/v1/workspaces/${wsB}/jobs/${created.id}`, ownerB)).status).toBe(404);

    const canceled = await call("post", `/v1/workspaces/${wsA}/jobs/${created.id}/cancel`, memberA);
    expect(canceled.status).toBe(202);
    expect(jobSchema.parse(canceled.body)).toMatchObject({ status: "CANCELED", cancelRequested: true });
    expect(code(await call("post", `/v1/workspaces/${wsA}/jobs/${created.id}/cancel`, memberA))).toBe("CONFLICT");
  });

  it("VIEWER não cancela", async () => {
    const created = jobSchema.parse((await search(wsA, ownerA, { municipalityIds: [CAMPINAS], niches: ["GYMS"] })).body);
    expect(code(await call("post", `/v1/workspaces/${wsA}/jobs/${created.id}/cancel`, viewerA))).toBe("FORBIDDEN");
    await cancelActive(wsA, ownerA);
  });
});

describe("leads", () => {
  it("cria lead manual com dados normalizados e lista com filtros", async () => {
    const res = await call("post", `/v1/workspaces/${wsA}/leads`, memberA, {
      name: "Clínica Exemplo LTDA",
      niche: "MEDICAL_CLINICS",
      municipalityId: CAMPINAS,
      website: "www.exemplo.com.br",
      phone: "(19) 3234-5678",
    });
    expect(res.status).toBe(201);
    const lead = leadSchema.parse(res.body);
    expect(lead).toMatchObject({
      domain: "exemplo.com.br",
      phone: "+551932345678",
      municipality: { id: CAMPINAS, name: "Campinas", uf: "SP" },
      sources: [expect.objectContaining({ provider: "MANUAL", license: null })],
    });

    const byText = pageSchema(leadSchema).parse(
      (await call("get", `/v1/workspaces/${wsA}/leads?q=clinica%20exemplo`, viewerA)).body,
    );
    expect(byText.items.map((l) => l.id)).toEqual([lead.id]);
    const byNiche = pageSchema(leadSchema).parse(
      (await call("get", `/v1/workspaces/${wsA}/leads?niche=LAW`, viewerA)).body,
    );
    expect(byNiche.items).toEqual([]);
  });

  it("rejeita telefone e site inválidos; VIEWER não cria; outro tenant não vê", async () => {
    expect(code(await call("post", `/v1/workspaces/${wsA}/leads`, ownerA, { name: "X", phone: "123" }))).toBe(
      "INVALID_INPUT",
    );
    expect(code(await call("post", `/v1/workspaces/${wsA}/leads`, ownerA, { name: "X", website: "javascript:x" }))).toBe(
      "INVALID_INPUT",
    );
    expect(code(await call("post", `/v1/workspaces/${wsA}/leads`, viewerA, { name: "X" }))).toBe("FORBIDDEN");
    expect((await call("get", `/v1/workspaces/${wsA}/leads`, ownerB)).status).toBe(404);
    const own = pageSchema(leadSchema).parse((await call("get", `/v1/workspaces/${wsB}/leads`, ownerB)).body);
    expect(own.items).toEqual([]);
  });

  it("pagina por cursor", async () => {
    for (const name of ["Lead 1", "Lead 2", "Lead 3"]) {
      await call("post", `/v1/workspaces/${wsB}/leads`, ownerB, { name });
    }
    const first = pageSchema(leadSchema).parse((await call("get", `/v1/workspaces/${wsB}/leads?limit=2`, ownerB)).body);
    expect(first.items.map((l) => l.name)).toEqual(["Lead 3", "Lead 2"]);
    const second = pageSchema(leadSchema).parse(
      (await call("get", `/v1/workspaces/${wsB}/leads?limit=2&cursor=${first.nextCursor}`, ownerB)).body,
    );
    expect(second.items.map((l) => l.name)).toEqual(["Lead 1"]);
    expect(second.nextCursor).toBeNull();
  });
});

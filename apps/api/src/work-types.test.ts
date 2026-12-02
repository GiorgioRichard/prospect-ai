/** Tipo de trabalho do lead (E18): sugestão, gravação com origem/autoria, histórico, filtro, RBAC e dois workspaces. */
import { randomUUID } from "node:crypto";
import { loadTestDatabaseEnv } from "@prospect-ai/db/testing";
import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  apiErrorSchema,
  leadDetailSchema,
  leadEventSchema,
  leadSchema,
  leadWorkTypesSchema,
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

async function call(method: "get" | "put", path: string, userId: string, body?: object) {
  const req = request(h.app)[method](path).set("Authorization", `Bearer ${await h.token(userId)}`);
  return body === undefined ? req : req.send(body);
}
const code = (res: request.Response) => apiErrorSchema.parse(res.body).code;
const url = (leadId: string, ws = wsA) => `/v1/workspaces/${ws}/leads/${leadId}/work-types`;
const put = (leadId: string, userId: string, body: object, ws = wsA) => call("put", url(leadId, ws), userId, body);

async function lead(name: string, niche: string | null = null, ws = wsA) {
  const id = randomUUID();
  await owner.query(`INSERT INTO "Lead" (id, "organizationId", name, "nameNormalized", niche) VALUES ($1, $2, $3, lower($3), $4)`, [
    id,
    ws,
    name,
    niche,
  ]);
  return id;
}

async function radarItem(leadId: string, service: string) {
  const profileId = randomUUID();
  const jobId = randomUUID();
  const runId = randomUUID();
  await owner.query(
    `INSERT INTO "CommercialProfile" (id, "organizationId", name, services, niches, "createdBy", "updatedBy")
     VALUES ($1, $2, $3, ARRAY[$4], '{GYMS}', $5, $5)`,
    [profileId, wsA, `Radar ${runId}`, service, ownerA],
  );
  await owner.query(
    `INSERT INTO "Job" (id, "organizationId", type, "idempotencyKey", "payloadHash", payload, "createdBy", status)
     VALUES ($1, $2, 'RADAR', $3, repeat('0', 64), '{}', $4, 'SUCCEEDED')`,
    [jobId, wsA, randomUUID(), ownerA],
  );
  await owner.query(
    `INSERT INTO "RadarRun" (id, "organizationId", "profileId", "weekStart", trigger, "jobId", "methodologyVersion", "createdBy")
     VALUES ($1, $2, $3, '2026-11-30', 'MANUAL', $4, 'score-v1-proposed', $5)`,
    [runId, wsA, profileId, jobId, ownerA],
  );
  await owner.query(
    `INSERT INTO "RadarItem" (id, "organizationId", "runId", "leadId", rank, service, points, "scoreClass", coverage, confidence, factors, "evidenceIds", action, services)
     VALUES (gen_random_uuid(), $1, $2, $3, 1, $4, 70, 'B', 0.85, 'HIGH', '{}', '{}', 'PREPARE_DIAGNOSTIC', '[]')`,
    [wsA, runId, leadId, service],
  );
}

async function addMember(userId: string, role: Role) {
  const res = await request(h.app)
    .post(`/v1/workspaces/${wsA}/members`)
    .set("Authorization", `Bearer ${await h.token(ownerA)}`)
    .send({ userId, role });
  expect(res.status).toBe(201);
}

beforeAll(async () => {
  h = await createTestHarness();
  await owner.connect();
  const create = async (userId: string, name: string) =>
    workspaceSchema.parse(
      (await request(h.app).post("/v1/workspaces").set("Authorization", `Bearer ${await h.token(userId)}`).send({ name })).body,
    ).id;
  wsA = await create(ownerA, "A");
  wsB = await create(ownerB, "B");
  await addMember(memberA, "MEMBER");
  await addMember(viewerA, "VIEWER");
  // Perfil do nicho DENTISTRY sem cidades: vale para qualquer cidade.
  await owner.query(
    `INSERT INTO "CommercialProfile" (id, "organizationId", name, services, niches, "createdBy", "updatedBy")
     VALUES (gen_random_uuid(), $1, 'Odonto', '{PRINT,SOCIAL_MEDIA,WEBSITE,BRANDING}', '{DENTISTRY}', $2, $2)`,
    [wsA, ownerA],
  );
});

afterAll(async () => {
  await owner.end();
  await h.close();
});

describe("GET /leads/:id/work-types", () => {
  it("sugere pelos perfis do nicho (até 3, ordem do catálogo) e pelo radar quando houver", async () => {
    const byProfile = await lead("Clínica Perfil", "DENTISTRY");
    const res = leadWorkTypesSchema.parse((await call("get", url(byProfile), viewerA)).body);
    expect(res).toEqual({ items: [], suggestion: { workTypes: ["WEBSITE", "BRANDING", "SOCIAL_MEDIA"], basis: "PROFILE" } });

    const byRadar = await lead("Clínica Radar", "DENTISTRY");
    await radarItem(byRadar, "SEO");
    expect(leadWorkTypesSchema.parse((await call("get", url(byRadar), viewerA)).body).suggestion).toEqual({
      workTypes: ["SEO"],
      basis: "RADAR",
    });

    const none = await lead("Sem nicho");
    expect(leadWorkTypesSchema.parse((await call("get", url(none), viewerA)).body).suggestion).toEqual({ workTypes: [], basis: null });
  });

  it("outro workspace não vê o lead", async () => {
    const id = await lead("Isolado", "DENTISTRY");
    expect((await call("get", url(id, wsB), ownerB)).status).toBe(404);
  });
});

describe("PUT /leads/:id/work-types", () => {
  it("aceita a sugestão (SUGGESTED), troca à mão (MANUAL) e registra no histórico com autoria", async () => {
    const id = await lead("Clínica Troca", "DENTISTRY");
    const accepted = await put(id, memberA, { workTypes: ["WEBSITE", "BRANDING"], expected: [], acceptSuggestion: true });
    expect(accepted.status).toBe(200);
    expect(leadWorkTypesSchema.parse(accepted.body).items).toMatchObject([
      { workType: "WEBSITE", origin: "SUGGESTED", setBy: memberA },
      { workType: "BRANDING", origin: "SUGGESTED", setBy: memberA },
    ]);

    const changed = await put(id, ownerA, { workTypes: ["WEBSITE", "PRINT"], expected: ["BRANDING", "WEBSITE"] });
    expect(changed.status).toBe(200);
    expect(leadWorkTypesSchema.parse(changed.body).items).toMatchObject([
      { workType: "WEBSITE", origin: "SUGGESTED", setBy: memberA },
      { workType: "PRINT", origin: "MANUAL", setBy: ownerA },
    ]);

    const history = pageSchema(leadEventSchema).parse((await request(h.app)
      .get(`/v1/workspaces/${wsA}/leads/${id}/events`)
      .set("Authorization", `Bearer ${await h.token(viewerA)}`)).body).items;
    expect(history.map((e) => ({ type: e.type, actorId: e.actorId, payload: e.payload }))).toEqual([
      { type: "WORK_TYPES_CHANGED", actorId: ownerA, payload: { from: ["WEBSITE", "BRANDING"], to: ["WEBSITE", "PRINT"], acceptedSuggestion: false } },
      { type: "WORK_TYPES_CHANGED", actorId: memberA, payload: { from: [], to: ["WEBSITE", "BRANDING"], acceptedSuggestion: true } },
    ]);

    // Sem mudança: não grava evento.
    expect((await put(id, ownerA, { workTypes: ["PRINT", "WEBSITE"], expected: ["WEBSITE", "PRINT"] })).status).toBe(200);
    const after = pageSchema(leadEventSchema).parse((await request(h.app)
      .get(`/v1/workspaces/${wsA}/leads/${id}/events`)
      .set("Authorization", `Bearer ${await h.token(viewerA)}`)).body).items;
    expect(after).toHaveLength(2);

    // Remover tudo também vale.
    const cleared = await put(id, memberA, { workTypes: [], expected: ["WEBSITE", "PRINT"] });
    expect(leadWorkTypesSchema.parse(cleared.body).items).toEqual([]);
  });

  it("aceitar sugestão só marca SUGGESTED o que estava nela", async () => {
    const id = await lead("Clínica Mista", "DENTISTRY");
    const res = await put(id, memberA, { workTypes: ["WEBSITE", "OTHER"], expected: [], acceptSuggestion: true });
    expect(leadWorkTypesSchema.parse(res.body).items).toMatchObject([
      { workType: "WEBSITE", origin: "SUGGESTED" },
      { workType: "OTHER", origin: "MANUAL" },
    ]);
  });

  it("409 quando outra pessoa mudou antes; 422 em corpo inválido", async () => {
    const id = await lead("Concorrência");
    expect((await put(id, memberA, { workTypes: ["SEO"], expected: [] })).status).toBe(200);
    const stale = await put(id, ownerA, { workTypes: ["PRINT"], expected: [] });
    expect(stale.status).toBe(409);
    expect(code(stale)).toBe("CONFLICT");
    expect((await put(id, ownerA, { workTypes: ["TATTOO"], expected: ["SEO"] })).status).toBe(422);
    expect((await put(id, ownerA, { workTypes: ["SEO", "SEO"], expected: ["SEO"] })).status).toBe(422);
  });

  it("leitor não altera; outro workspace recebe 404 e não altera", async () => {
    const id = await lead("Protegido");
    const viewer = await put(id, viewerA, { workTypes: ["SEO"], expected: [] });
    expect(viewer.status).toBe(403);
    expect(code(viewer)).toBe("FORBIDDEN");
    expect((await put(id, ownerB, { workTypes: ["SEO"], expected: [] }, wsB)).status).toBe(404);
    expect((await put(id, ownerB, { workTypes: ["SEO"], expected: [] })).status).toBe(404);
    const { rows } = await owner.query(`SELECT 1 FROM "LeadWorkType" WHERE "leadId" = $1`, [id]);
    expect(rows).toHaveLength(0);
  });
});

describe("listagens", () => {
  it("lead traz tipos marcados ou a sugestão; filtro por tipo usa só os marcados", async () => {
    const marked = await lead("Filtro Marcado", "DENTISTRY");
    const suggested = await lead("Filtro Sugerido", "DENTISTRY");
    await put(marked, memberA, { workTypes: ["PRINT"], expected: [] });

    const list = pageSchema(leadSchema).parse((await call("get", `/v1/workspaces/${wsA}/leads?q=filtro`, viewerA)).body).items;
    const byId = new Map(list.map((l) => [l.id, l]));
    expect(byId.get(marked)).toMatchObject({ workTypes: [{ workType: "PRINT", origin: "MANUAL" }], suggestedWorkTypes: [] });
    expect(byId.get(suggested)).toMatchObject({ workTypes: [], suggestedWorkTypes: ["WEBSITE", "BRANDING", "SOCIAL_MEDIA"] });

    const filtered = pageSchema(leadSchema).parse((await call("get", `/v1/workspaces/${wsA}/leads?workType=PRINT`, viewerA)).body).items;
    expect(filtered.map((l) => l.id)).toContain(marked);
    expect(filtered.map((l) => l.id)).not.toContain(suggested);
    expect((await call("get", `/v1/workspaces/${wsA}/leads?workType=TATTOO`, viewerA)).status).toBe(422);

    const otherWs = pageSchema(leadSchema).parse((await call("get", `/v1/workspaces/${wsB}/leads?workType=PRINT`, ownerB)).body).items;
    expect(otherWs).toEqual([]);

    const detail = leadDetailSchema.parse((await call("get", `/v1/workspaces/${wsA}/leads/${suggested}`, viewerA)).body);
    expect(detail.suggestedWorkTypes).toEqual(["WEBSITE", "BRANDING", "SOCIAL_MEDIA"]);
  });

  it("cartões do pipeline trazem tipos e sugestão", async () => {
    const marked = await lead("Pipe Marcado", "DENTISTRY");
    await put(marked, memberA, { workTypes: ["SOCIAL_MEDIA", "WEBSITE"], expected: [] });
    const board = pipelineSchema.parse((await call("get", `/v1/workspaces/${wsA}/pipeline`, viewerA)).body);
    const card = board.columns.flatMap((c) => c.items).find((c) => c.id === marked);
    expect(card).toMatchObject({ workTypes: ["WEBSITE", "SOCIAL_MEDIA"], suggestedWorkTypes: [] });
  });
});

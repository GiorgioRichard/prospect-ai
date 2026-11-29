import { randomUUID } from "node:crypto";
import { loadTestDatabaseEnv } from "@prospect-ai/db/testing";
import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiErrorSchema, pilotOverviewSchema, pilotPlanSchema, workspaceSchema, type Role } from "@prospect-ai/contracts";
import { createTestHarness, type TestHarness } from "./testing/harness.js";

let h: TestHarness;
const owner = new pg.Client({ connectionString: loadTestDatabaseEnv().ownerUrl });
const app = new pg.Client({ connectionString: loadTestDatabaseEnv().appUrl });
const ownerA = randomUUID();
const memberA = randomUUID();
const ownerB = randomUUID();
let wsA: string;
let wsB: string;
const SP = 3550308;
const OTHER = 3509502;

async function call(method: "get" | "post" | "patch" | "put" | "delete", path: string, userId: string, body?: object) {
  const req = request(h.app)[method](path).set("Authorization", `Bearer ${await h.token(userId)}`);
  return body === undefined ? req : req.send(body);
}
const code = (res: request.Response) => apiErrorSchema.parse(res.body).code;
const W = () => `/v1/workspaces/${wsA}`;
const overview = async (userId = memberA) => pilotOverviewSchema.parse((await call("get", `${W()}/pilot`, userId)).body);

async function lead(fields: { niche?: string; city?: number; stage?: string; website?: string | null; createdAt?: string }) {
  const id = randomUUID();
  await owner.query(
    `INSERT INTO "Lead" (id, "organizationId", name, "nameNormalized", niche, "municipalityId", stage, website, "createdAt")
     VALUES ($1, $2, 'L', 'l', $3, $4, $5, $6, $7)`,
    [id, wsA, fields.niche ?? "DENTISTRY", fields.city ?? SP, fields.stage ?? "NEW", fields.website ?? null, fields.createdAt ?? "2026-11-02T00:00:00Z"],
  );
  return id;
}

async function addMember(userId: string, role: Role) {
  expect((await call("post", `/v1/workspaces/${wsA}/members`, ownerA, { userId, role })).status).toBe(201);
}

beforeAll(async () => {
  h = await createTestHarness();
  await owner.connect();
  await app.connect();
  wsA = workspaceSchema.parse((await call("post", "/v1/workspaces", ownerA, { name: "A" })).body).id;
  wsB = workspaceSchema.parse((await call("post", "/v1/workspaces", ownerB, { name: "B" })).body).id;
  await addMember(memberA, "MEMBER");
});

afterAll(async () => {
  await app.end();
  await owner.end();
  await h.close();
});

const planBody = {
  name: "Piloto dentistas e advogados",
  segments: ["DENTISTRY", "LAW"],
  municipalityIds: [SP],
  startDate: "2026-11-01",
  endDate: "2026-12-31",
  sampleTarget: 2,
};

describe("piloto (aceite: métricas e decisão go/no-go)", () => {
  let planId = "";

  it("só OWNER/ADMIN cria; um ativo por workspace; membros veem", async () => {
    expect((await call("post", `${W()}/pilot`, memberA, planBody)).status).toBe(403);
    const created = await call("post", `${W()}/pilot`, ownerA, planBody);
    expect(created.status).toBe(201);
    planId = pilotPlanSchema.parse(created.body).id;
    expect((await call("post", `${W()}/pilot`, ownerA, planBody)).status).toBe(409);
    const view = await overview();
    expect(view.plan).toMatchObject({ id: planId, status: "ACTIVE", targetCompanies: 300, precisionTarget: 0.9, municipalities: [{ id: SP }] });
    expect(view.gates).toHaveLength(9);
  });

  it("métricas no escopo do piloto, conferidas número por número", async () => {
    const a = await lead({ stage: "WON", website: "a.com" });
    await lead({ niche: "LAW", stage: "CONTACTED" });
    await lead({ niche: "BEAUTY" }); // fora dos segmentos
    await lead({ city: OTHER }); // fora das cidades
    await lead({ createdAt: "2027-02-01T00:00:00Z" }); // depois do período
    await owner.query(
      `INSERT INTO "LeadEvent" (id, "organizationId", "leadId", "actorId", type, payload) VALUES
       (gen_random_uuid(), $1, $2, $3, 'STAGE_CHANGED', '{"from":"NEW","to":"INTERESTED","lostReason":null,"note":null}'),
       (gen_random_uuid(), $1, $2, $3, 'STAGE_CHANGED', '{"from":"INTERESTED","to":"WON","lostReason":null,"note":null}')`,
      [wsA, a, ownerA],
    );
    const ev = randomUUID();
    await owner.query(
      `INSERT INTO "Evidence" (id, "organizationId", "leadId", "signalCode", "observedValue", status, "methodologyVersion", "observedAt", "expiresAt")
       VALUES ($1, $2, $3, 'HTTPS_VALID', '{"valid": false}', 'HUMAN_VERIFIED', 'audit-http-v1', now(), now() + interval '20 days')`,
      [ev, wsA, a],
    );
    await owner.query(
      `INSERT INTO "EvidenceReview" (id, "organizationId", "evidenceId", reason, decision, "fromStatus", "toStatus", "reviewerId")
       VALUES (gen_random_uuid(), $1, $2, 'HUMAN', 'APPROVE', 'DETECTED', 'HUMAN_VERIFIED', $3)`,
      [wsA, ev, ownerA],
    );
    expect((await call("post", `${W()}/pilot/${planId}/costs`, ownerA, { description: "Horas de prospecção", incurredOn: "2026-11-10", hours: 2.5, hourlyRateCents: 8000 })).status).toBe(201);
    expect((await call("post", `${W()}/pilot/${planId}/costs`, memberA, { description: "x", incurredOn: "2026-11-10", amountCents: 1 })).status).toBe(403);
    expect((await call("post", `${W()}/pilot/${planId}/costs`, ownerA, { description: "x", incurredOn: "2026-11-10" })).status).toBe(422);

    const view = await overview();
    const m = view.metrics;
    expect(m?.companies).toMatchObject({ total: 2, bySegment: { DENTISTRY: 1, LAW: 1 } });
    expect(m?.coverage[0]).toMatchObject({ segment: "ALL", total: 2, website: 0.5 });
    expect(m?.funnel).toEqual({ companies: 2, contacted: 2, replied: 1, interested: 1, won: 1, lost: 0 });
    expect(m?.responseRate).toBe(0.5);
    expect(m?.precision).toMatchObject({ approved: 1, rejected: 0, value: 1, sample: 1, sampleTarget: 2 });
    expect(m?.cost).toEqual({ totalCents: 20000, opportunities: 1, perOpportunityCents: 20000 });
    expect(view.gates.find((g) => g.gate === "G3_PRECISION")?.status).toBe("PENDING"); // amostra 1 de 2
    expect(view.costs[0]).toMatchObject({ amountCents: 20000, hours: 2.5, hourlyRateCents: 8000 });

    const csv = await call("get", `${W()}/pilot/${planId}/metrics.csv`, memberA);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.text).toContain("empresas;2");
    expect(csv.text).toContain("custo_por_oportunidade_centavos;20000");
  });

  it("gates manuais com nota; automáticos não aceitam marcação", async () => {
    const res = await call("put", `${W()}/pilot/${planId}/gates/PENTEST`, ownerA, { status: "PASS", note: "Relatório do pentest de 20/11" });
    expect(res.status).toBe(200);
    expect((await call("put", `${W()}/pilot/${planId}/gates/G3_PRECISION`, ownerA, { status: "PASS", note: "x" })).status).toBe(422);
    expect((await call("put", `${W()}/pilot/${planId}/gates/PENTEST`, memberA, { status: "PASS", note: "x" })).status).toBe(403);
    expect((await overview()).gates.find((g) => g.gate === "PENTEST")).toMatchObject({ status: "PASS", note: "Relatório do pentest de 20/11", checkedBy: ownerA });
  });

  it("decisão: GO exige todos os gates aprovados; decisão congela métricas e encerra o piloto", async () => {
    const go = await call("post", `${W()}/pilot/${planId}/decision`, ownerA, { decision: "GO", justification: "Tudo certo para seguir" });
    expect([go.status, code(go)]).toEqual([422, "INVALID_INPUT"]);
    expect((await call("post", `${W()}/pilot/${planId}/decision`, memberA, { decision: "ITERATE", justification: "Precisa de mais dados" })).status).toBe(403);
    const decided = await call("post", `${W()}/pilot/${planId}/decision`, ownerA, {
      decision: "ITERATE",
      justification: "Amostra de revisão ainda pequena; repetir com mais empresas",
    });
    expect(decided.status).toBe(201);

    // Dados novos não mudam o retrato congelado.
    await lead({});
    const view = await overview();
    expect(view.plan?.status).toBe("CLOSED");
    expect(view.decision).toMatchObject({ decision: "ITERATE", decidedBy: ownerA });
    expect(view.metrics?.companies.total).toBe(2);

    // Encerrado não muda mais (API e banco).
    expect((await call("post", `${W()}/pilot/${planId}/costs`, ownerA, { description: "y", incurredOn: "2026-11-10", amountCents: 1 })).status).toBe(409);
    await expect(owner.query(`UPDATE "PilotPlan" SET name = 'x' WHERE id = $1`, [planId])).rejects.toThrow(/encerrado/);
    await expect(owner.query(`INSERT INTO "PilotCost" (id, "organizationId", "planId", description, "amountCents", "incurredOn", "createdBy") VALUES (gen_random_uuid(), $2, $1, 'z', 1, '2026-11-10', $3)`, [planId, wsA, ownerA])).rejects.toThrow(/encerrado/);
    expect((await call("delete", `${W()}/pilot/${planId}/costs/${randomUUID()}`, ownerA)).status).toBe(409);
    await app.query("BEGIN");
    await app.query("SELECT set_config('app.user_id', $1, true)", [ownerA]);
    await expect(app.query(`UPDATE "PilotDecision" SET justification = 'mudei mudei mudei'`)).rejects.toMatchObject({ code: "42501" });
    await app.query("ROLLBACK");

    // Depois da decisão, um novo piloto pode começar.
    expect((await call("post", `${W()}/pilot`, ownerA, { ...planBody, name: "Piloto 2" })).status).toBe(201);
  });

  it("outro workspace não vê nem mexe", async () => {
    const plan = (await overview()).plan;
    expect((await call("get", `/v1/workspaces/${wsB}/pilot`, ownerB)).body).toMatchObject({ plan: null });
    expect((await call("get", `${W()}/pilot`, ownerB)).status).toBe(404);
    expect((await call("post", `/v1/workspaces/${wsB}/pilot/${plan?.id ?? ""}/costs`, ownerB, { description: "x", incurredOn: "2026-11-10", amountCents: 1 })).status).toBe(404);
  });

  it("apagar o workspace continua possível com piloto encerrado e custos (cascata)", async () => {
    const closed = await owner.query(`SELECT id FROM "PilotPlan" WHERE "organizationId" = $1 AND status = 'CLOSED'`, [wsA]);
    expect(closed.rowCount).toBe(1);
    await owner.query(`DELETE FROM "Organization" WHERE id = $1`, [wsA]);
    expect((await owner.query(`SELECT count(*)::int AS n FROM "PilotCost" WHERE "organizationId" = $1`, [wsA])).rows[0].n).toBe(0);
  });
});

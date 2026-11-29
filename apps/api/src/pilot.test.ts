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

  it("métricas agregadas no banco: fontes, envio, perda mais recente, diagnóstico, revisões e escopo", async () => {
    const wsC = workspaceSchema.parse((await call("post", "/v1/workspaces", ownerA, { name: "C" })).body).id;
    const created = await call("post", `/v1/workspaces/${wsC}/pilot`, ownerA, { ...planBody, segments: ["DENTISTRY"], sampleTarget: 1 });
    expect(created.status).toBe(201);
    const insertLead = async (niche: string, stage: string, createdAt = "2026-11-02T00:00:00Z") => {
      const id = randomUUID();
      await owner.query(
        `INSERT INTO "Lead" (id, "organizationId", name, "nameNormalized", niche, "municipalityId", stage, website, "createdAt")
         VALUES ($1, $2, 'L', 'l', $3, $4, $5, 'x.com', $6)`,
        [id, wsC, niche, SP, stage, createdAt],
      );
      return id;
    };
    const event = (leadId: string, type: string, payload: object, at: string) =>
      owner.query(
        `INSERT INTO "LeadEvent" (id, "organizationId", "leadId", "actorId", type, payload, "createdAt") VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6)`,
        [wsC, leadId, ownerA, type, JSON.stringify(payload), at],
      );
    const evidence = async (leadId: string, status = "HUMAN_VERIFIED") => {
      const id = randomUUID();
      await owner.query(
        `INSERT INTO "Evidence" (id, "organizationId", "leadId", "signalCode", "observedValue", status, "methodologyVersion", "observedAt", "expiresAt")
         VALUES ($1, $2, $3, 'HTTPS_VALID', '{"valid": false}', $4, 'audit-http-v1', now(), now() + interval '20 days')`,
        [id, wsC, leadId, status],
      );
      return id;
    };
    const review = (evidenceId: string, reason: string, decision: string | null, at: string) =>
      owner.query(
        `INSERT INTO "EvidenceReview" (id, "organizationId", "evidenceId", reason, decision, "fromStatus", "toStatus", note, "reviewerId", "createdAt")
         VALUES (gen_random_uuid(), $1, $2, $3, $4, 'DETECTED', 'HUMAN_VERIFIED', $5, $6, $7)`,
        [wsC, evidenceId, reason, decision, decision === "REJECT" ? "Sinal errado" : null, reason === "HUMAN" ? ownerA : null, at],
      );

    // L1: duas fontes, mensagem enviada, respondeu e perdeu duas vezes (vale a perda mais recente).
    const l1 = await insertLead("DENTISTRY", "LOST");
    for (const [provider, externalId] of [["OSM", "n1"], ["OSM", "n2"], ["CSV", "c1"]]) {
      await owner.query(`INSERT INTO "LeadSource" (id, "organizationId", "leadId", provider, "externalId") VALUES (gen_random_uuid(), $1, $2, $3, $4)`, [
        wsC,
        l1,
        provider,
        externalId,
      ]);
    }
    await event(l1, "MESSAGE_SENT", {}, "2026-11-03T00:00:00Z");
    await event(l1, "STAGE_CHANGED", { from: "CONTACTED", to: "REPLIED", lostReason: null, note: null }, "2026-11-04T00:00:00Z");
    await event(l1, "STAGE_CHANGED", { from: "REPLIED", to: "LOST", lostReason: "NO_BUDGET", note: null }, "2026-11-05T00:00:00Z");
    await event(l1, "STAGE_CHANGED", { from: "REPLIED", to: "LOST", lostReason: "CHOSE_COMPETITOR", note: null }, "2026-11-08T00:00:00Z");
    // Diagnóstico com duas versões prontas (vale a primeira: 12 h) e uma pendente; link só na segunda.
    const diagnostic = randomUUID();
    const job = randomUUID();
    await owner.query(`INSERT INTO "Diagnostic" (id, "organizationId", "leadId", "currentVersion", "createdBy") VALUES ($1, $2, $3, 3, $4)`, [diagnostic, wsC, l1, ownerA]);
    await owner.query(
      `INSERT INTO "Job" (id, "organizationId", type, "idempotencyKey", "payloadHash", payload, "createdBy", status) VALUES ($1, $2, 'DIAGNOSTIC', 'k', repeat('0', 64), '{}', $3, 'SUCCEEDED')`,
      [job, wsC, ownerA],
    );
    const versions: string[] = [];
    for (const [n, status, readyAt] of [[1, "READY", "2026-11-02T12:00:00Z"], [2, "READY", "2026-11-03T00:00:00Z"], [3, "PENDING", null]] as const) {
      const id = randomUUID();
      versions.push(id);
      await owner.query(
        `INSERT INTO "DiagnosticVersion" (id, "organizationId", "diagnosticId", version, "evidenceIds", "jobId", "createdBy", status, "readyAt", pdf, "pdfSha256", content)
         SELECT $1, $2, $3, $4, ARRAY[gen_random_uuid()], $5, $6, $7, $8::timestamp, r.pdf, r.sha, r.content
           FROM (SELECT CASE WHEN $7 = 'READY' THEN '\\x25504446'::bytea END AS pdf,
                        CASE WHEN $7 = 'READY' THEN repeat('a', 64) END AS sha,
                        CASE WHEN $7 = 'READY' THEN '{}'::jsonb END AS content) r`,
        [id, wsC, diagnostic, n, job, ownerA, status, readyAt],
      );
    }
    await owner.query(
      `INSERT INTO "DiagnosticShare" (id, "organizationId", "versionId", "tokenHash", "expiresAt", "createdBy") VALUES (gen_random_uuid(), $1, $2, repeat('d', 64), now() + interval '30 days', $3)`,
      [wsC, versions[1], ownerA],
    );

    // L2: perdido sem motivo em texto (conta como UNKNOWN); evento com destino inválido é ignorado.
    const l2 = await insertLead("DENTISTRY", "LOST");
    await event(l2, "STAGE_CHANGED", { from: "NEW", to: 5 }, "2026-11-04T00:00:00Z");
    await event(l2, "STAGE_CHANGED", { from: "NEW", to: "LOST", lostReason: null, note: null }, "2026-11-06T00:00:00Z");

    // L3: duas evidências revisadas; na primeira vale a última decisão (rejeição). Conflito não conta.
    const l3 = await insertLead("DENTISTRY", "NEW");
    const e1 = await evidence(l3);
    await review(e1, "HUMAN", "APPROVE", "2026-11-04T00:00:00Z");
    await review(e1, "HUMAN", "REJECT", "2026-11-05T00:00:00Z");
    await review(e1, "CONFLICT", null, "2026-11-06T00:00:00Z");
    const e2 = await evidence(l3, "DETECTED");
    await review(e2, "HUMAN", "APPROVE", "2026-11-04T00:00:00Z");

    // Fora do escopo (segmento): nada dele entra nas métricas.
    const outside = await insertLead("BEAUTY", "WON");
    await event(outside, "MESSAGE_SENT", {}, "2026-11-03T00:00:00Z");
    await review(await evidence(outside), "HUMAN", "APPROVE", "2026-11-04T00:00:00Z");

    const view = pilotOverviewSchema.parse((await call("get", `/v1/workspaces/${wsC}/pilot`, ownerA)).body);
    const m = view.metrics;
    expect(m?.companies).toEqual({ total: 3, target: 300, bySegment: { DENTISTRY: 3 }, bySource: { OSM: 1, CSV: 1 } });
    expect(m?.funnel).toEqual({ companies: 3, contacted: 1, replied: 1, interested: 0, won: 0, lost: 2 });
    expect(m?.lostReasons).toEqual({ CHOSE_COMPETITOR: 1, UNKNOWN: 1 });
    expect(m?.precision).toMatchObject({ approved: 1, rejected: 1, value: 0.5, sample: 2 });
    expect(m?.timeToDiagnosticHours).toEqual({ count: 1, median: 12, p90: 12 });
    expect(m?.journey).toEqual({ audited: true, diagnosticShared: true, messageSent: true, suppressionTested: false });
    expect(view.gates.find((g) => g.gate === "G3_PRECISION")?.status).toBe("FAIL");

    // Outro workspace não enxerga nada disso.
    expect((await call("get", `/v1/workspaces/${wsC}/pilot`, ownerB)).status).toBe(404);
  });

  it("apagar o workspace continua possível com piloto encerrado e custos (cascata)", async () => {
    const closed = await owner.query(`SELECT id FROM "PilotPlan" WHERE "organizationId" = $1 AND status = 'CLOSED'`, [wsA]);
    expect(closed.rowCount).toBe(1);
    await owner.query(`DELETE FROM "Organization" WHERE id = $1`, [wsA]);
    expect((await owner.query(`SELECT count(*)::int AS n FROM "PilotCost" WHERE "organizationId" = $1`, [wsA])).rows[0].n).toBe(0);
  });
});

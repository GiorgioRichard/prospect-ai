import { randomUUID } from "node:crypto";
import { loadTestDatabaseEnv } from "@prospect-ai/db/testing";
import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  apiErrorSchema,
  commercialProfileSchema,
  leadScoresSchema,
  pageSchema,
  radarItemSchema,
  radarRunSchema,
  workspaceSchema,
  type Role,
} from "@prospect-ai/contracts";
import { radarWeekStart } from "@prospect-ai/domain";
import { createTestHarness, type TestHarness } from "./testing/harness.js";

let h: TestHarness;
const owner = new pg.Client({ connectionString: loadTestDatabaseEnv().ownerUrl });
const ownerA = randomUUID();
const memberA = randomUUID();
const viewerA = randomUUID();
const ownerB = randomUUID();
let wsA: string;
let wsB: string;
let profileA: string;
const SP = 3550308;

async function call(method: "get" | "post", path: string, userId: string, body?: object, key?: string) {
  let req = request(h.app)[method](path).set("Authorization", `Bearer ${await h.token(userId)}`);
  if (key) req = req.set("Idempotency-Key", key);
  return body === undefined ? req : req.send(body);
}
const code = (res: request.Response) => apiErrorSchema.parse(res.body).code;
const newKey = () => `radar-${randomUUID()}`;

async function addMember(userId: string, role: Role) {
  expect((await call("post", `/v1/workspaces/${wsA}/members`, ownerA, { userId, role })).status).toBe(201);
}

async function lead(ws: string, name: string) {
  const id = randomUUID();
  await owner.query(
    `INSERT INTO "Lead" (id, "organizationId", name, "nameNormalized", niche, "municipalityId", website, phone)
     VALUES ($1, $2, $3, lower($3), 'DENTISTRY', $4, 'x.com.br', '+5511900000000')`,
    [id, ws, name, SP],
  );
  return id;
}

/** Simula o worker: marca o job como concluído e grava um item no snapshot. */
async function completeRun(runId: string, leadId: string) {
  await owner.query(`UPDATE "Job" SET status = 'SUCCEEDED', "finishedAt" = now() WHERE id = (SELECT "jobId" FROM "RadarRun" WHERE id = $1)`, [runId]);
  const score = {
    service: "SEO",
    points: 74,
    scoreClass: "B",
    coverage: 0.85,
    confidence: "HIGH",
    factors: { technicalNeed: 1, serviceFit: 1, commercialSignals: 0.667, commercialCapacity: null, dataQuality: 0.6 },
    evidenceIds: [],
    latestEvidenceAt: null,
    action: "PREPARE_DIAGNOSTIC",
    methodologyVersion: "score-v1-proposed",
  };
  const item = await owner.query(
    `INSERT INTO "RadarItem" (id, "organizationId", "runId", "leadId", rank, service, points, "scoreClass", coverage, confidence, factors, "evidenceIds", action, services)
     SELECT gen_random_uuid(), "organizationId", id, $2, 1, 'SEO', 74, 'B', 0.85, 'HIGH', $3, '{}', 'PREPARE_DIAGNOSTIC', $4 FROM "RadarRun" WHERE id = $1
     RETURNING id`,
    [runId, leadId, score.factors, JSON.stringify([score])],
  );
  await owner.query(`UPDATE "RadarRun" SET "itemCount" = 1, candidates = 1, "completedAt" = now() WHERE id = $1`, [runId]);
  return item.rows[0].id as string;
}

beforeAll(async () => {
  h = await createTestHarness();
  await owner.connect();
  wsA = workspaceSchema.parse((await call("post", "/v1/workspaces", ownerA, { name: "A" })).body).id;
  wsB = workspaceSchema.parse((await call("post", "/v1/workspaces", ownerB, { name: "B" })).body).id;
  await addMember(memberA, "MEMBER");
  await addMember(viewerA, "VIEWER");
  const profile = await call("post", `/v1/workspaces/${wsA}/profiles`, ownerA, {
    name: "Dentistas",
    services: ["SEO", "BRANDING"],
    niches: ["DENTISTRY"],
    municipalityIds: [SP],
  });
  profileA = commercialProfileSchema.parse(profile.body).id;
});

afterAll(async () => {
  await owner.end();
  await h.close();
});

describe("POST /radar-runs", () => {
  it("cria o radar da semana (202) e, pedindo de novo com outra chave, devolve o mesmo (200)", async () => {
    const res = await call("post", `/v1/workspaces/${wsA}/radar-runs`, memberA, { profileId: profileA }, newKey());
    expect(res.status).toBe(202);
    const run = radarRunSchema.parse(res.body);
    expect(run).toMatchObject({ profileId: profileA, profileName: "Dentistas", trigger: "MANUAL", status: "QUEUED", weekStart: radarWeekStart(new Date()) });

    const again = await call("post", `/v1/workspaces/${wsA}/radar-runs`, ownerA, { profileId: profileA }, newKey());
    expect(again.status).toBe(200);
    expect(radarRunSchema.parse(again.body).id).toBe(run.id);

    const list = pageSchema(radarRunSchema).parse((await call("get", `/v1/workspaces/${wsA}/radar-runs?profileId=${profileA}`, viewerA)).body);
    expect(list.items.map((r) => r.id)).toEqual([run.id]);
    expect(radarRunSchema.parse((await call("get", `/v1/workspaces/${wsA}/radar-runs/${run.id}`, viewerA)).body).id).toBe(run.id);
  });

  it("VIEWER 403, sem chave 422, perfil de outro workspace 404", async () => {
    const viewer = await call("post", `/v1/workspaces/${wsA}/radar-runs`, viewerA, { profileId: profileA }, newKey());
    expect([viewer.status, code(viewer)]).toEqual([403, "FORBIDDEN"]);
    expect((await call("post", `/v1/workspaces/${wsA}/radar-runs`, memberA, { profileId: profileA })).status).toBe(422);
    const cross = await call("post", `/v1/workspaces/${wsB}/radar-runs`, ownerB, { profileId: profileA }, newKey());
    expect(cross.status).toBe(404);
    expect((await call("get", `/v1/workspaces/${wsA}/radar-runs`, ownerB)).status).toBe(404);
  });
});

describe("itens, filtros e feedback", () => {
  it("lista o snapshot com filtros e registra feedback por pessoa", async () => {
    const run = pageSchema(radarRunSchema).parse((await call("get", `/v1/workspaces/${wsA}/radar-runs?profileId=${profileA}`, viewerA)).body)
      .items[0];
    if (!run) throw new Error("sem radar");
    const leadId = await lead(wsA, "Clínica Sorriso");
    const itemId = await completeRun(run.id, leadId);

    const items = pageSchema(radarItemSchema).parse((await call("get", `/v1/workspaces/${wsA}/radar-runs/${run.id}/items`, viewerA)).body);
    expect(items.items).toHaveLength(1);
    expect(items.items[0]).toMatchObject({
      rank: 1,
      service: "SEO",
      points: 74,
      confidence: "HIGH",
      intent: "NO_INTERACTION",
      lead: { id: leadId, name: "Clínica Sorriso", municipality: { id: SP } },
      feedback: { relevant: 0, notRelevant: 0, mine: null },
    });
    expect(items.items[0]?.factors.commercialCapacity).toBeNull();

    const none = pageSchema(radarItemSchema).parse(
      (await call("get", `/v1/workspaces/${wsA}/radar-runs/${run.id}/items?scoreClass=A`, viewerA)).body,
    );
    expect(none.items).toEqual([]);
    const byCity = pageSchema(radarItemSchema).parse(
      (await call("get", `/v1/workspaces/${wsA}/radar-runs/${run.id}/items?municipalityId=${SP}&confidence=HIGH`, viewerA)).body,
    );
    expect(byCity.items).toHaveLength(1);

    const fb = await call("post", `/v1/workspaces/${wsA}/radar-items/${itemId}/feedback`, memberA, { relevant: true, note: "Bom alvo" });
    expect(fb.body).toMatchObject({ relevant: 1, notRelevant: 0, mine: { relevant: true, note: "Bom alvo" } });
    const changed = await call("post", `/v1/workspaces/${wsA}/radar-items/${itemId}/feedback`, memberA, { relevant: false });
    expect(changed.body).toMatchObject({ relevant: 0, notRelevant: 1 });
    await call("post", `/v1/workspaces/${wsA}/radar-items/${itemId}/feedback`, ownerA, { relevant: true });
    const after = pageSchema(radarItemSchema).parse((await call("get", `/v1/workspaces/${wsA}/radar-runs/${run.id}/items`, memberA)).body);
    expect(after.items[0]?.feedback).toEqual({ relevant: 1, notRelevant: 1, mine: { relevant: false, note: null } });

    expect((await call("post", `/v1/workspaces/${wsA}/radar-items/${itemId}/feedback`, viewerA, { relevant: true })).status).toBe(403);
    expect((await call("post", `/v1/workspaces/${wsB}/radar-items/${itemId}/feedback`, ownerB, { relevant: true })).status).toBe(404);
  });
});

describe("GET /leads/:id/scores", () => {
  it("recalcula com as evidências válidas de agora, por perfil e serviço", async () => {
    const leadId = await lead(wsA, "Score atual");
    await owner.query(
      `INSERT INTO "Evidence" (id, "organizationId", "leadId", "signalCode", "observedValue", status, "methodologyVersion", "observedAt", "expiresAt") VALUES
       (gen_random_uuid(), $1, $2, 'SEO_TITLE', '{"present": false}', 'HUMAN_VERIFIED', 'audit-http-v1', now(), now() + interval '30 days'),
       (gen_random_uuid(), $1, $2, 'SEO_CANONICAL', '{"present": false}', 'DETECTED', 'audit-http-v1', now(), now() + interval '30 days')`,
      [wsA, leadId],
    );
    const scores = leadScoresSchema.parse((await call("get", `/v1/workspaces/${wsA}/leads/${leadId}/scores`, viewerA)).body);
    expect(scores.profiles).toHaveLength(1);
    const [best, other] = scores.profiles[0]?.scores ?? [];
    expect(best).toMatchObject({ service: "SEO", factors: { technicalNeed: 1, serviceFit: 1, dataQuality: 0.2, commercialCapacity: null } });
    expect(best?.evidenceIds).toHaveLength(1); // a DETECTED não conta
    expect(other?.service).toBe("BRANDING");
    expect((await call("get", `/v1/workspaces/${wsB}/leads/${leadId}/scores`, ownerB)).status).toBe(404);
  });
});

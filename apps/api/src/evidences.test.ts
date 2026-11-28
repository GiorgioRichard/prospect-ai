import { randomUUID } from "node:crypto";
import { loadTestDatabaseEnv } from "@prospect-ai/db/testing";
import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  apiErrorSchema,
  evidenceSummarySchema,
  evidenceWithReviewsSchema,
  leadDetailSchema,
  leadEvidenceHistorySchema,
  pageSchema,
  reviewQueueItemSchema,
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

async function call(method: "get" | "post", path: string, userId: string, body?: object) {
  const req = request(h.app)[method](path).set("Authorization", `Bearer ${await h.token(userId)}`);
  return body === undefined ? req : req.send(body);
}
const code = (res: request.Response) => apiErrorSchema.parse(res.body).code;
const review = (ws: string, evidenceId: string, userId: string, body: object) =>
  call("post", `/v1/workspaces/${ws}/evidences/${evidenceId}/reviews`, userId, body);

async function lead(ws: string, name: string) {
  const id = randomUUID();
  await owner.query(`INSERT INTO "Lead" (id, "organizationId", name, "nameNormalized", website) VALUES ($1, $2, $3, lower($3), 'x.com.br')`, [
    id,
    ws,
    name,
  ]);
  return id;
}

async function evidence(
  ws: string,
  leadId: string,
  opts: { signal?: string; status?: string; minutesAgo?: number; expiresIn?: string } = {},
) {
  const id = randomUUID();
  await owner.query(
    `INSERT INTO "Evidence" (id, "organizationId", "leadId", "signalCode", "observedValue", status, "methodologyVersion", "observedAt", "expiresAt")
     VALUES ($1, $2, $3, $4, '{"valid": false}', $5, 'audit-http-v1', now() - make_interval(mins => $6), now() + $7::interval)`,
    [id, ws, leadId, opts.signal ?? "HTTPS_VALID", opts.status ?? "DETECTED", opts.minutesAgo ?? 0, opts.expiresIn ?? "30 days"],
  );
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

describe("POST /evidences/:id/reviews", () => {
  it("MEMBER aprova; o histórico registra quem, quando e de/para", async () => {
    const ev = await evidence(wsA, await lead(wsA, "Aprovar"));
    const res = await review(wsA, ev, memberA, { decision: "APPROVE", expectedStatus: "DETECTED" });
    expect(res.status).toBe(200);
    const body = evidenceWithReviewsSchema.parse(res.body);
    expect(body.status).toBe("HUMAN_VERIFIED");
    expect(body.verifiedAt).not.toBeNull();
    expect(body.reviews).toMatchObject([
      { reason: "HUMAN", decision: "APPROVE", fromStatus: "DETECTED", toStatus: "HUMAN_VERIFIED", reviewerId: memberA, note: null },
    ]);
  });

  it("rejeitar exige nota; depois a decisão pode ser revista e tudo fica no histórico", async () => {
    const ev = await evidence(wsA, await lead(wsA, "Rejeitar"));
    const semNota = await review(wsA, ev, memberA, { decision: "REJECT", expectedStatus: "DETECTED" });
    expect(semNota.status).toBe(422);

    const rejeitada = await review(wsA, ev, memberA, { decision: "REJECT", note: "O site tem HTTPS", expectedStatus: "DETECTED" });
    expect(evidenceWithReviewsSchema.parse(rejeitada.body).status).toBe("REJECTED");

    const revista = await review(wsA, ev, ownerA, { decision: "APPROVE", note: "Conferi de novo", expectedStatus: "REJECTED" });
    const body = evidenceWithReviewsSchema.parse(revista.body);
    expect(body.status).toBe("HUMAN_VERIFIED");
    expect(body.reviews.map((r) => [r.decision, r.reviewerId])).toEqual([
      ["REJECT", memberA],
      ["APPROVE", ownerA],
    ]);
  });

  it("409 quando o estado mudou desde que a pessoa abriu", async () => {
    const ev = await evidence(wsA, await lead(wsA, "Concorrência"));
    expect((await review(wsA, ev, memberA, { decision: "APPROVE", expectedStatus: "DETECTED" })).status).toBe(200);
    const late = await review(wsA, ev, ownerA, { decision: "REJECT", note: "não", expectedStatus: "DETECTED" });
    expect(late.status).toBe(409);
  });

  it("409 quando há auditoria mais recente do mesmo sinal", async () => {
    const leadId = await lead(wsA, "Antiga");
    const old = await evidence(wsA, leadId, { minutesAgo: 60 });
    await evidence(wsA, leadId);
    const res = await review(wsA, old, memberA, { decision: "APPROVE", expectedStatus: "DETECTED" });
    expect(res.status).toBe(409);
  });

  it("422 para inconclusiva e expirada (inclusive vencida antes da varredura)", async () => {
    const leadId = await lead(wsA, "Não revisável");
    const inconclusive = await evidence(wsA, leadId, { status: "INCONCLUSIVE" });
    expect((await review(wsA, inconclusive, memberA, { decision: "APPROVE", expectedStatus: "INCONCLUSIVE" })).status).toBe(422);
    const due = await evidence(wsA, leadId, { signal: "SEO_TITLE", minutesAgo: 120, expiresIn: "-1 minute" });
    expect((await review(wsA, due, memberA, { decision: "APPROVE", expectedStatus: "DETECTED" })).status).toBe(409);
    const res = await review(wsA, due, memberA, { decision: "APPROVE", expectedStatus: "EXPIRED" });
    expect(res.status).toBe(422);
  });

  it("VIEWER recebe 403; outro workspace recebe 404", async () => {
    const ev = await evidence(wsA, await lead(wsA, "RBAC"));
    const viewer = await review(wsA, ev, viewerA, { decision: "APPROVE", expectedStatus: "DETECTED" });
    expect([viewer.status, code(viewer)]).toEqual([403, "FORBIDDEN"]);
    const outsider = await review(wsB, ev, ownerB, { decision: "APPROVE", expectedStatus: "DETECTED" });
    expect([outsider.status, code(outsider)]).toEqual([404, "NOT_FOUND"]);
    const cross = await review(wsA, ev, ownerB, { decision: "APPROVE", expectedStatus: "DETECTED" });
    expect(cross.status).toBe(404);
  });
});

describe("fila, resumo e histórico", () => {
  it("fila mostra só pendentes vigentes e mais recentes de cada sinal, com paginação e filtro", async () => {
    await owner.query(`DELETE FROM "Evidence" WHERE "organizationId" = $1`, [wsA]);
    const leadId = await lead(wsA, "Fila");
    await evidence(wsA, leadId, { minutesAgo: 30 }); // substituída pela de baixo
    const latest = await evidence(wsA, leadId, { minutesAgo: 1 });
    const title = await evidence(wsA, leadId, { signal: "SEO_TITLE", minutesAgo: 2 });
    const conflict = await evidence(wsA, leadId, { signal: "SEO_CANONICAL", status: "PENDING_REVIEW", minutesAgo: 3 });
    await evidence(wsA, leadId, { signal: "MOBILE_VIEWPORT", status: "HUMAN_VERIFIED" });
    await evidence(wsA, leadId, { signal: "SEO_NOINDEX", status: "INCONCLUSIVE" });
    await evidence(wsA, leadId, { signal: "SEO_META_DESCRIPTION", minutesAgo: 60, expiresIn: "-1 minute" });

    const first = pageSchema(reviewQueueItemSchema).parse((await call("get", `/v1/workspaces/${wsA}/evidences?limit=2`, viewerA)).body);
    expect(first.items.map((i) => i.id)).toEqual([latest, title]);
    expect(first.items[0]?.lead).toMatchObject({ id: leadId, name: "Fila" });
    const second = pageSchema(reviewQueueItemSchema).parse(
      (await call("get", `/v1/workspaces/${wsA}/evidences?limit=2&cursor=${first.nextCursor ?? ""}`, viewerA)).body,
    );
    expect(second.items.map((i) => i.id)).toEqual([conflict]);
    expect(second.nextCursor).toBeNull();

    const filtered = pageSchema(reviewQueueItemSchema).parse(
      (await call("get", `/v1/workspaces/${wsA}/evidences?signalCode=SEO_TITLE`, viewerA)).body,
    );
    expect(filtered.items.map((i) => i.id)).toEqual([title]);

    const outsider = pageSchema(reviewQueueItemSchema).parse((await call("get", `/v1/workspaces/${wsB}/evidences`, ownerB)).body);
    expect(outsider.items).toEqual([]);
    expect((await call("get", `/v1/workspaces/${wsA}/evidences`, ownerB)).status).toBe(404);
  });

  it("resumo conta pendentes, conflitos e a precisão pela última decisão humana", async () => {
    await owner.query(`DELETE FROM "Evidence" WHERE "organizationId" = $1`, [wsA]);
    const leadId = await lead(wsA, "Resumo");
    const a = await evidence(wsA, leadId, { signal: "SEO_TITLE" });
    const b = await evidence(wsA, leadId, { signal: "SEO_CANONICAL" });
    await evidence(wsA, leadId, { signal: "SEO_NOINDEX", status: "PENDING_REVIEW" });
    await evidence(wsA, leadId, { signal: "HTTPS_VALID" });
    await review(wsA, a, memberA, { decision: "APPROVE", expectedStatus: "DETECTED" });
    await review(wsA, b, memberA, { decision: "APPROVE", expectedStatus: "DETECTED" });
    await review(wsA, b, memberA, { decision: "REJECT", note: "Revendo", expectedStatus: "HUMAN_VERIFIED" });

    const summary = evidenceSummarySchema.parse((await call("get", `/v1/workspaces/${wsA}/evidences/summary`, viewerA)).body);
    expect(summary).toEqual({
      pending: 2,
      conflicts: 1,
      approved: 1,
      rejected: 1,
      precision: 0.5,
      target: { precision: 0.9, sample: 100 },
    });
  });

  it("histórico do lead traz todas as evidências com as revisões; detalhe mostra estado efetivo", async () => {
    const leadId = await lead(wsA, "Histórico");
    const old = await evidence(wsA, leadId, { minutesAgo: 60 });
    await review(wsA, old, memberA, { decision: "APPROVE", expectedStatus: "DETECTED" });
    await evidence(wsA, leadId, { signal: "SEO_TITLE", minutesAgo: 120, expiresIn: "-1 minute" });
    const recent = await evidence(wsA, leadId);

    const history = leadEvidenceHistorySchema.parse((await call("get", `/v1/workspaces/${wsA}/leads/${leadId}/evidences`, viewerA)).body);
    expect(history.items.map((i) => i.id)[0]).toBe(recent);
    expect(history.items.find((i) => i.id === old)?.reviews).toHaveLength(1);

    const detail = leadDetailSchema.parse((await call("get", `/v1/workspaces/${wsA}/leads/${leadId}`, viewerA)).body);
    expect(detail.evidences.find((e) => e.signalCode === "SEO_TITLE")?.status).toBe("EXPIRED");
    expect(detail.evidences.find((e) => e.signalCode === "HTTPS_VALID")?.id).toBe(recent);

    expect((await call("get", `/v1/workspaces/${wsB}/leads/${leadId}/evidences`, ownerB)).status).toBe(404);
  });
});

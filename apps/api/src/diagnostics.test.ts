import { randomUUID } from "node:crypto";
import { loadTestDatabaseEnv } from "@prospect-ai/db/testing";
import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  apiErrorSchema,
  createShareResultSchema,
  diagnosticVersionSchema,
  leadDiagnosticSchema,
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
const FAKE_PDF = Buffer.from("%PDF-1.7\nteste\n%%EOF");

async function call(method: "get" | "post" | "delete", path: string, userId: string, body?: object, key?: string) {
  let req = request(h.app)[method](path).set("Authorization", `Bearer ${await h.token(userId)}`);
  if (key) req = req.set("Idempotency-Key", key);
  return body === undefined ? req : req.send(body);
}
const code = (res: request.Response) => apiErrorSchema.parse(res.body).code;
const W = () => `/v1/workspaces/${wsA}`;
const newKey = () => `diag-${randomUUID()}`;

async function lead(name: string, email: string | null = null) {
  const id = randomUUID();
  await owner.query(`INSERT INTO "Lead" (id, "organizationId", name, "nameNormalized", email) VALUES ($1, $2, $3, lower($3), $4)`, [
    id,
    wsA,
    name,
    email,
  ]);
  return id;
}

async function evidence(leadId: string, signal: string, status = "HUMAN_VERIFIED") {
  const id = randomUUID();
  await owner.query(
    `INSERT INTO "Evidence" (id, "organizationId", "leadId", "signalCode", "observedValue", status, "methodologyVersion", "observedAt", "expiresAt")
     VALUES ($1, $2, $3, $4, '{"valid": false}', $5, 'audit-http-v1', now(), now() + interval '20 days')`,
    [id, wsA, leadId, signal, status],
  );
  return id;
}

/** Simula o worker: conclui o job e grava o PDF da versão. */
async function finish(versionId: string) {
  await owner.query(`UPDATE "Job" SET status = 'SUCCEEDED', "finishedAt" = now() WHERE id = (SELECT "jobId" FROM "DiagnosticVersion" WHERE id = $1)`, [
    versionId,
  ]);
  await owner.query(
    `UPDATE "DiagnosticVersion" SET status = 'READY', pdf = $2, "pdfSha256" = repeat('a', 64), "pdfBytes" = $3, content = '{"issues": 1}', "readyAt" = now() WHERE id = $1`,
    [versionId, FAKE_PDF, FAKE_PDF.length],
  );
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

describe("POST /leads/:id/diagnostics", () => {
  it("só evidências aprovadas e vigentes; idempotente; nova versão para correção", async () => {
    const leadId = await lead("Versões");
    const ok = await evidence(leadId, "HTTPS_VALID");
    const pending = await evidence(leadId, "SEO_TITLE", "DETECTED");

    const bad = await call("post", `${W()}/leads/${leadId}/diagnostics`, memberA, { evidenceIds: [ok, pending] }, newKey());
    expect(bad.status).toBe(422);
    expect(apiErrorSchema.parse(bad.body).details).toEqual({ invalidIds: [pending] });
    expect((await call("post", `${W()}/leads/${leadId}/diagnostics`, memberA, { evidenceIds: [ok] })).status).toBe(422); // sem chave

    const key = newKey();
    const first = await call("post", `${W()}/leads/${leadId}/diagnostics`, memberA, { evidenceIds: [ok] }, key);
    expect(first.status).toBe(202);
    const v1 = diagnosticVersionSchema.parse(first.body);
    expect(v1).toMatchObject({ version: 1, status: "PENDING", evidenceCount: 1 });
    const again = await call("post", `${W()}/leads/${leadId}/diagnostics`, memberA, { evidenceIds: [ok] }, key);
    expect([again.status, diagnosticVersionSchema.parse(again.body).id]).toEqual([200, v1.id]);
    expect((await call("post", `${W()}/leads/${leadId}/diagnostics`, memberA, { evidenceIds: [ok, ok] }, key)).status).toBe(422);

    await finish(v1.id);
    const second = diagnosticVersionSchema.parse((await call("post", `${W()}/leads/${leadId}/diagnostics`, memberA, { evidenceIds: [ok] }, newKey())).body);
    expect(second.version).toBe(2);
    await finish(second.id);
    const all = leadDiagnosticSchema.parse((await call("get", `${W()}/leads/${leadId}/diagnostic`, viewerA)).body);
    expect(all.versions.map((v) => [v.version, v.status])).toEqual([
      [2, "READY"],
      [1, "READY"],
    ]);
  });

  it("VIEWER 403; lead de outro workspace 404; evidência de outro lead 422", async () => {
    const leadId = await lead("RBAC");
    const other = await lead("Outro");
    const evOther = await evidence(other, "HTTPS_VALID");
    expect((await call("post", `${W()}/leads/${leadId}/diagnostics`, viewerA, { evidenceIds: [evOther] }, newKey())).status).toBe(403);
    expect((await call("post", `/v1/workspaces/${wsB}/leads/${leadId}/diagnostics`, ownerB, { evidenceIds: [evOther] }, newKey())).status).toBe(404);
    expect((await call("post", `${W()}/leads/${leadId}/diagnostics`, memberA, { evidenceIds: [evOther] }, newKey())).status).toBe(422);
  });
});

describe("compartilhamento (aceite: versão e revogação)", () => {
  async function readyVersion(name: string, email: string | null = null) {
    const leadId = await lead(name, email);
    const ev = await evidence(leadId, "HTTPS_VALID");
    const v = diagnosticVersionSchema.parse((await call("post", `${W()}/leads/${leadId}/diagnostics`, memberA, { evidenceIds: [ev] }, newKey())).body);
    const diagnostic = leadDiagnosticSchema.parse((await call("get", `${W()}/leads/${leadId}/diagnostic`, memberA)).body);
    return { leadId, versionId: v.id, diagnosticId: diagnostic.id ?? "" };
  }

  it("link só para versão pronta; token aparece uma vez; abre sem login; revogado deixa de abrir", async () => {
    const { leadId, versionId, diagnosticId } = await readyVersion("Compartilhar");
    expect((await call("post", `${W()}/diagnostics/${diagnosticId}/shares`, memberA, { versionId })).status).toBe(409);
    await finish(versionId);

    const created = await call("post", `${W()}/diagnostics/${diagnosticId}/shares`, memberA, { versionId });
    expect(created.status).toBe(201);
    const share = createShareResultSchema.parse(created.body);
    expect(share.sharePath).toBe(`/r/${share.token}`);
    expect(share.share).toMatchObject({ status: "ACTIVE", version: 1, accessCount: 0 });
    const days = (new Date(share.share.expiresAt).getTime() - Date.now()) / 86_400_000;
    expect(Math.round(days)).toBe(30);

    // O token não volta em nenhuma leitura posterior nem fica no banco.
    const listed = await call("get", `${W()}/leads/${leadId}/diagnostic`, viewerA);
    expect(JSON.stringify(listed.body)).not.toContain(share.token);
    const stored = await owner.query(`SELECT "tokenHash" FROM "DiagnosticShare" WHERE id = $1`, [share.share.id]);
    expect(stored.rows[0].tokenHash).not.toBe(share.token);

    const pub = await request(h.app).get(`/public/reports/${share.token}`);
    expect(pub.status).toBe(200);
    expect(pub.headers["content-type"]).toContain("application/pdf");
    expect(pub.headers["x-robots-tag"]).toBe("noindex, nofollow");
    expect(pub.headers["cache-control"]).toBe("no-store");
    expect(pub.headers["referrer-policy"]).toBe("no-referrer");
    expect(Buffer.from(pub.body as Buffer).subarray(0, 5).toString()).toBe("%PDF-");

    expect((await call("delete", `${W()}/shares/${share.share.id}`, memberA)).status).toBe(204);
    expect((await request(h.app).get(`/public/reports/${share.token}`)).status).toBe(404);
    const after = leadDiagnosticSchema.parse((await call("get", `${W()}/leads/${leadId}/diagnostic`, viewerA)).body);
    expect(after.versions[0]?.shares[0]).toMatchObject({ status: "REVOKED", accessCount: 1 });
  });

  it("expirado, token inválido e outro workspace dão 404; validade acima de 90 dias 422", async () => {
    const { versionId, diagnosticId } = await readyVersion("Expira");
    await finish(versionId);
    const share = createShareResultSchema.parse((await call("post", `${W()}/diagnostics/${diagnosticId}/shares`, memberA, { versionId })).body);
    await owner.query(`UPDATE "DiagnosticShare" SET "createdAt" = now() - interval '31 days', "expiresAt" = now() - interval '1 day' WHERE id = $1`, [
      share.share.id,
    ]);
    expect((await request(h.app).get(`/public/reports/${share.token}`)).status).toBe(404);
    expect((await request(h.app).get(`/public/reports/nao-e-token`)).status).toBe(404);
    const tooLong = new Date(Date.now() + 91 * 86_400_000).toISOString();
    expect((await call("post", `${W()}/diagnostics/${diagnosticId}/shares`, memberA, { versionId, expiresAt: tooLong })).status).toBe(422);
    expect((await call("post", `/v1/workspaces/${wsB}/diagnostics/${diagnosticId}/shares`, ownerB, { versionId })).status).toBe(404);
    expect((await call("delete", `/v1/workspaces/${wsB}/shares/${share.share.id}`, ownerB)).status).toBe(404);
    const viewer = await call("post", `${W()}/diagnostics/${diagnosticId}/shares`, viewerA, { versionId });
    expect([viewer.status, code(viewer)]).toEqual([403, "FORBIDDEN"]);
  });

  it("lead com opt-out não recebe link; download autenticado funciona", async () => {
    const { leadId, versionId, diagnosticId } = await readyVersion("Opt-out", "optout@exemplo.com.br");
    await finish(versionId);
    expect((await call("post", `${W()}/leads/${leadId}/opt-out`, memberA, {})).status).toBe(201);
    expect((await call("post", `${W()}/diagnostics/${diagnosticId}/shares`, memberA, { versionId })).status).toBe(409);

    const pdf = await call("get", `${W()}/diagnostic-versions/${versionId}/pdf`, viewerA);
    expect(pdf.status).toBe(200);
    expect(pdf.headers["content-disposition"]).toBe('attachment; filename="diagnostico-opt-out-v1.pdf"');
    expect((await call("get", `/v1/workspaces/${wsB}/diagnostic-versions/${versionId}/pdf`, ownerB)).status).toBe(404);
  });
});

/** Backup do workspace (E17): exportar, prévia e restauração (criação do job), com RBAC e isolamento. */
import { randomUUID } from "node:crypto";
import { loadTestDatabaseEnv } from "@prospect-ai/db/testing";
import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  apiErrorSchema,
  backupFileSchema,
  backupPreviewSchema,
  jobSchema,
  leadSchema,
  workspaceSchema,
  type BackupFile,
  type Role,
} from "@prospect-ai/contracts";
import { BACKUP_LIMITS, NICHE_CODES, SERVICE_CODES, backupChecksum } from "@prospect-ai/domain";
import { createTestHarness, type TestHarness } from "./testing/harness.js";

const CAMPINAS = 3509502;
let h: TestHarness;
const owner = new pg.Client({ connectionString: loadTestDatabaseEnv().ownerUrl });
const ownerA = randomUUID();
const adminA = randomUUID();
const memberA = randomUUID();
const viewerA = randomUUID();
const ownerB = randomUUID();
const outsider = randomUUID();
let wsA: string;
let wsB: string;
let leadA: string;

const auth = async (userId: string) => `Bearer ${await h.token(userId)}`;
const error = (res: request.Response) => apiErrorSchema.parse(res.body);

async function call(method: "get" | "post" | "patch", path: string, userId: string, body?: object) {
  const req = request(h.app)[method](path).set("Authorization", await auth(userId));
  return body === undefined ? req : req.send(body);
}

const exportBackup = async (ws: string, userId: string) => call("get", `/v1/workspaces/${ws}/backup`, userId);

async function preview(ws: string, userId: string, content: string | Buffer) {
  return request(h.app)
    .post(`/v1/workspaces/${ws}/backup/preview`)
    .set("Authorization", await auth(userId))
    .attach("file", Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8"), "backup.json");
}

async function restore(
  ws: string,
  userId: string,
  content: string,
  fields: Record<string, string> = { conflictMode: "KEEP", confirm: "true" },
  key = `rst-${randomUUID()}`,
) {
  let req = request(h.app)
    .post(`/v1/workspaces/${ws}/backup/restore`)
    .set("Authorization", await auth(userId))
    .set("Idempotency-Key", key);
  for (const [name, value] of Object.entries(fields)) req = req.field(name, value);
  return req.attach("file", Buffer.from(content, "utf8"), "backup.json");
}

/** Recalcula o checksum, como faria alguém que edita o arquivo de propósito. */
function resign(file: BackupFile): BackupFile {
  return { ...file, checksum: backupChecksum(file.data) };
}

beforeAll(async () => {
  h = await createTestHarness();
  await owner.connect();
  wsA = workspaceSchema.parse((await call("post", "/v1/workspaces", ownerA, { name: "Agência A" })).body).id;
  wsB = workspaceSchema.parse((await call("post", "/v1/workspaces", ownerB, { name: "Agência B" })).body).id;
  for (const [userId, role] of [
    [adminA, "ADMIN"],
    [memberA, "MEMBER"],
    [viewerA, "VIEWER"],
  ] as [string, Role][]) {
    expect((await call("post", `/v1/workspaces/${wsA}/members`, ownerA, { userId, role })).status).toBe(201);
  }

  // Workspace A: perfil, leads com nota, mudança de etapa e opt-out, e uma busca concluída.
  const profile = { name: "Clínicas Campinas", services: [SERVICE_CODES[0]], niches: [NICHE_CODES[0]], municipalityIds: [CAMPINAS] };
  expect((await call("post", `/v1/workspaces/${wsA}/profiles`, ownerA, profile)).status).toBe(201);
  const lead = leadSchema.parse(
    (
      await call("post", `/v1/workspaces/${wsA}/leads`, ownerA, {
        name: "Clínica Sorriso",
        municipalityId: CAMPINAS,
        phone: "(19) 3234-5678",
        email: "contato@sorriso.com.br",
        website: "https://sorriso.com.br",
      })
    ).body,
  );
  leadA = lead.id;
  expect((await call("post", `/v1/workspaces/${wsA}/leads/${leadA}/notes`, ownerA, { text: "Prefere contato à tarde" })).status).toBe(201);
  expect((await call("patch", `/v1/workspaces/${wsA}/leads/${leadA}/stage`, ownerA, { stage: "CONTACTED", expectedVersion: 0 })).status).toBe(200);
  expect((await call("post", `/v1/workspaces/${wsA}/leads/${leadA}/opt-out`, ownerA, {})).status).toBe(201);
  expect((await call("post", `/v1/workspaces/${wsA}/leads`, ownerA, { name: "Padaria Central", municipalityId: CAMPINAS })).status).toBe(201);
  await owner.query(
    `INSERT INTO "Job" (id, "organizationId", type, status, "idempotencyKey", "payloadHash", payload, result, "createdBy", "finishedAt")
     VALUES ($1, $2, 'OSM_SEARCH', 'SUCCEEDED', $3, $4, $5, $6, $7, now())`,
    [
      randomUUID(),
      wsA,
      `k-${randomUUID()}`,
      "0".repeat(64),
      { municipalityIds: [CAMPINAS], niches: [NICHE_CODES[0]], limit: 200 },
      { created: 2, updated: 0, merged: 0, duplicateCandidates: 0, skipped: 0, coverage: [] },
      ownerA,
    ],
  );

  // Workspace B tem um lead e um perfil que não podem vazar para A.
  expect((await call("post", `/v1/workspaces/${wsB}/leads`, ownerB, { name: "Segredo de B", municipalityId: CAMPINAS })).status).toBe(201);
});

afterAll(async () => {
  await owner.end();
  await h.close();
});

describe("exportação", () => {
  it("gera arquivo versionado e válido, com perfis, buscas, leads, histórico e opt-out", async () => {
    const res = await exportBackup(wsA, adminA);
    expect(res.status).toBe(200);
    expect(res.headers["content-disposition"]).toMatch(/attachment; filename="prospect-ai-backup-\d{4}-\d{2}-\d{2}\.json"/);
    const file = backupFileSchema.parse(JSON.parse(res.text));
    expect(file.schemaVersion).toBe(1);
    expect(file.checksum).toBe(backupChecksum(file.data));
    expect(file.counts).toMatchObject({ profiles: 1, jobs: 1, leads: 2 });
    expect(file.data.profiles[0]).toMatchObject({ name: "Clínicas Campinas", municipalityIds: [CAMPINAS] });
    const sorriso = file.data.leads.find((l) => l.name === "Clínica Sorriso");
    expect(sorriso).toMatchObject({ stage: "CONTACTED", optOut: ["EMAIL", "PHONE"] });
    expect(sorriso?.events.map((e) => e.type)).toEqual(["NOTE", "STAGE_CHANGED"]);
    expect(sorriso?.sources[0]?.provider).toBe("MANUAL");
  });

  it("não leva dados de outro workspace nem segredos", async () => {
    const text = (await exportBackup(wsA, ownerA)).text;
    expect(text).not.toContain("Segredo de B");
    for (const secret of ["contactHash", "tokenHash", "pdf", "confirmKey", "input"]) expect(text).not.toContain(`"${secret}"`);
  });

  it("só OWNER/ADMIN exportam; fora do workspace é 404", async () => {
    expect((await exportBackup(wsA, memberA)).status).toBe(403);
    expect((await exportBackup(wsA, viewerA)).status).toBe(403);
    expect((await exportBackup(wsA, outsider)).status).toBe(404);
    expect((await exportBackup(wsA, ownerB)).status).toBe(404);
  });
});

describe("prévia da restauração", () => {
  it("em outro workspace tudo é novo; no mesmo, tudo é duplicado; nada é gravado", async () => {
    const text = (await exportBackup(wsA, ownerA)).text;
    const before = await owner.query(`SELECT count(*)::int AS n FROM "Lead"`);

    const intoB = backupPreviewSchema.parse((await preview(wsB, ownerB, text)).body);
    expect(intoB).toMatchObject({
      source: { workspaceName: "Agência A", schemaVersion: 1 },
      profiles: { total: 1, new: 1, existing: 0 },
      leads: { total: 2, new: 2, duplicates: 0 },
      jobs: { total: 1, new: 1, alreadyRestored: 0 },
      events: 2,
      optOuts: 1,
    });

    const intoA = backupPreviewSchema.parse((await preview(wsA, ownerA, text)).body);
    expect(intoA.leads).toMatchObject({ new: 0, duplicates: 2 });
    expect(intoA.profiles).toMatchObject({ new: 0, existing: 1 });
    expect(intoA.existingProfileNames).toEqual(["Clínicas Campinas"]);
    expect(intoA.duplicateSamples[0]).toMatchObject({ reason: "SOURCE" });

    expect((await owner.query(`SELECT count(*)::int AS n FROM "Lead"`)).rows[0].n).toBe(before.rows[0].n);
  });

  it("recusa arquivo adulterado (checksum), contagens trocadas e JSON quebrado", async () => {
    const file = backupFileSchema.parse(JSON.parse((await exportBackup(wsA, ownerA)).text));
    const tampered = structuredClone(file);
    const first = tampered.data.leads[0];
    if (first) first.name = "Nome trocado à mão";
    const res = await preview(wsA, ownerA, JSON.stringify(tampered));
    expect(res.status).toBe(422);
    expect(error(res).message).toContain("checksum");

    const wrongCounts = resign({ ...file, counts: { ...file.counts, leads: 99 } });
    const counts = await preview(wsA, ownerA, JSON.stringify(wrongCounts));
    expect(counts.status).toBe(422);
    expect(error(counts).details).toEqual(expect.arrayContaining([expect.objectContaining({ path: "counts.leads" })]));

    const extraField = resign({ ...file, data: { ...file.data, leads: file.data.leads.map((l) => ({ ...l, admin: true })) } });
    expect((await preview(wsA, ownerA, JSON.stringify(extraField))).status).toBe(422);

    expect((await preview(wsA, ownerA, "{ não é json")).status).toBe(422);
    expect((await preview(wsA, ownerA, JSON.stringify({ ...file, schemaVersion: 2 }))).status).toBe(422);
  });

  it("recusa arquivo acima de 10 MB e acima do limite de leads", async () => {
    const big = await preview(wsA, ownerA, Buffer.alloc(BACKUP_LIMITS.maxBytes + 1, 0x20));
    expect(big.status).toBe(422);
    expect(error(big).message).toContain("10 MB");

    const file = backupFileSchema.parse(JSON.parse((await exportBackup(wsA, ownerA)).text));
    const template = file.data.leads[1];
    if (!template) throw new Error("lead de exemplo ausente");
    const leads = Array.from({ length: BACKUP_LIMITS.maxLeads + 1 }, () => ({ ...template, id: randomUUID(), events: [], sources: [] }));
    const tooMany = resign({ ...file, counts: { ...file.counts, leads: leads.length, events: 0 }, data: { ...file.data, leads } });
    const res = await preview(wsA, ownerA, JSON.stringify(tooMany));
    expect(res.status).toBe(422);
    expect(error(res).details).toEqual(expect.arrayContaining([expect.objectContaining({ path: "data.leads" })]));
  });

  it("recusa cidade fora do IBGE", async () => {
    const file = backupFileSchema.parse(JSON.parse((await exportBackup(wsA, ownerA)).text));
    const bad = resign({ ...file, data: { ...file.data, leads: file.data.leads.map((l) => ({ ...l, municipalityId: 9999999 })) } });
    const res = await preview(wsB, ownerB, JSON.stringify(bad));
    expect(res.status).toBe(422);
    expect(error(res).message).toContain("IBGE");
  });

  it("só OWNER/ADMIN do workspace de destino", async () => {
    const text = (await exportBackup(wsA, ownerA)).text;
    expect((await preview(wsA, memberA, text)).status).toBe(403);
    expect((await preview(wsA, viewerA, text)).status).toBe(403);
    expect((await preview(wsB, ownerA, text)).status).toBe(404);
  });
});

describe("restauração", () => {
  it("exige confirmação explícita, modo válido e Idempotency-Key", async () => {
    const text = (await exportBackup(wsA, ownerA)).text;
    expect((await restore(wsB, ownerB, text, { conflictMode: "KEEP" })).status).toBe(422);
    expect((await restore(wsB, ownerB, text, { conflictMode: "OVERWRITE_ALL", confirm: "true" })).status).toBe(422);
    const noKey = await request(h.app)
      .post(`/v1/workspaces/${wsB}/backup/restore`)
      .set("Authorization", await auth(ownerB))
      .field("conflictMode", "KEEP")
      .field("confirm", "true")
      .attach("file", Buffer.from(text, "utf8"), "backup.json");
    expect(noKey.status).toBe(422);
  });

  it("cria um job BACKUP_RESTORE no workspace de destino, idempotente e invisível no outro", async () => {
    const text = (await exportBackup(wsA, ownerA)).text;
    const key = `rst-${randomUUID()}`;
    const res = await restore(wsB, ownerB, text, { conflictMode: "FILL", confirm: "true" }, key);
    expect(res.status).toBe(202);
    const job = jobSchema.parse(res.body);
    expect(job).toMatchObject({ type: "BACKUP_RESTORE", status: "QUEUED", payload: { conflictMode: "FILL", sourceWorkspaceName: "Agência A" } });
    expect(JSON.stringify(res.body)).not.toContain("Clínica Sorriso");

    const again = await restore(wsB, ownerB, text, { conflictMode: "FILL", confirm: "true" }, key);
    expect(jobSchema.parse(again.body).id).toBe(job.id);
    expect((await restore(wsB, ownerB, text, { conflictMode: "REPLACE", confirm: "true" }, key)).status).toBe(409);

    expect((await call("get", `/v1/workspaces/${wsB}/jobs/${job.id}`, ownerB)).status).toBe(200);
    expect((await call("get", `/v1/workspaces/${wsA}/jobs/${job.id}`, ownerA)).status).toBe(404);
    // Ainda nada foi gravado em B: quem grava é o worker.
    const leadsB = await owner.query(`SELECT count(*)::int AS n FROM "Lead" WHERE "organizationId" = $1`, [wsB]);
    expect(leadsB.rows[0].n).toBe(1);
  });

  it("MEMBER não restaura, e quem não é membro recebe 404", async () => {
    const text = (await exportBackup(wsA, ownerA)).text;
    expect((await restore(wsA, memberA, text)).status).toBe(403);
    expect((await restore(wsB, ownerA, text)).status).toBe(404);
  });
});

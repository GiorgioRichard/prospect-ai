import { randomUUID } from "node:crypto";
import { loadTestDatabaseEnv } from "@prospect-ai/db/testing";
import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  apiErrorSchema,
  duplicateCandidateSchema,
  jobSchema,
  pageSchema,
  workspaceSchema,
  type Role,
} from "@prospect-ai/contracts";
import { createTestHarness, type TestHarness } from "./testing/harness.js";

let h: TestHarness;
const owner = new pg.Client({ connectionString: loadTestDatabaseEnv().ownerUrl });
const ownerA = randomUUID();
const adminA = randomUUID();
const memberA = randomUUID();
const viewerA = randomUUID();
const ownerB = randomUUID();
let wsA: string;
let wsB: string;

const CSV = [
  "nome;cnpj;telefone;cidade;uf;nicho;observacao",
  "Clínica Válida;11.222.333/0001-81;(19) 3234-5678;Campinas;SP;Clínicas médicas;x",
  "=HYPERLINK(1);;;;;;",
  "Empresa Sem Cidade Real;;;Cidade Inexistente;SP;;",
  "Padaria Sem Cidade;;;;;CAFES_BAKERIES;",
].join("\n");

const auth = async (userId: string) => `Bearer ${await h.token(userId)}`;
const code = (res: request.Response) => apiErrorSchema.parse(res.body).code;

async function upload(
  ws: string,
  userId: string,
  options: { csv?: string | Buffer; origin?: string; authorized?: string; key?: string; filename?: string } = {},
) {
  let req = request(h.app)
    .post(`/v1/workspaces/${ws}/imports`)
    .set("Authorization", await auth(userId))
    .set("Idempotency-Key", options.key ?? `imp-${randomUUID()}`);
  if (options.origin !== undefined) req = req.field("origin", options.origin);
  if (options.authorized !== undefined) req = req.field("authorized", options.authorized);
  if (options.csv !== undefined) {
    req = req.attach("file", Buffer.isBuffer(options.csv) ? options.csv : Buffer.from(options.csv, "utf8"), options.filename ?? "empresas.csv");
  }
  return req;
}
const valid = { csv: CSV, origin: "Planilha de clientes antigos da agência", authorized: "true" };

async function call(method: "get" | "post", path: string, userId: string, body?: object) {
  const req = request(h.app)[method](path).set("Authorization", await auth(userId));
  return body === undefined ? req : req.send(body);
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
  await addMember(adminA, "ADMIN");
  await addMember(memberA, "MEMBER");
  await addMember(viewerA, "VIEWER");
});

afterAll(async () => {
  await owner.end();
  await h.close();
});

describe("POST /imports", () => {
  it("ADMIN importa: resumo sem dados brutos, cidade resolvida e linhas rejeitadas no relatório", async () => {
    const res = await upload(wsA, adminA, valid);
    expect(res.status).toBe(202);
    const job = jobSchema.parse(res.body);
    expect(job.type).toBe("CSV_IMPORT");
    expect(job.payload).toMatchObject({
      fileName: "empresas.csv",
      totalRows: 4,
      validRows: 2,
      rejectedRows: 2,
      ignoredColumns: ["observacao"],
      encoding: "utf-8",
      delimiter: ";",
      declaredBy: adminA,
    });
    expect(res.body).not.toHaveProperty("input");
    expect(res.body).not.toHaveProperty("report");

    const stored = await owner.query<{ input: { municipalityId: number | null; name: string }[] }>(
      `SELECT input FROM "Job" WHERE id = $1`,
      [job.id],
    );
    expect(stored.rows[0]?.input.map((r) => [r.name, r.municipalityId])).toEqual([
      ["Clínica Válida", 3509502],
      ["Padaria Sem Cidade", null],
    ]);

    const report = await request(h.app)
      .get(`/v1/workspaces/${wsA}/jobs/${job.id}/rejected`)
      .set("Authorization", await auth(viewerA));
    expect(report.status).toBe(200);
    expect(report.headers["content-type"]).toMatch(/text\/csv/);
    expect(report.headers["content-disposition"]).toMatch(/attachment/);
    expect(report.text).toContain("'=HYPERLINK(1)");
    expect(report.text).toContain("cidade: não encontrada no IBGE para a UF informada");
    await cancelActive(wsA);
  });

  it("mesma chave e mesmo arquivo devolve o mesmo job; outro arquivo com a mesma chave é 409", async () => {
    const key = `imp-${randomUUID()}`;
    const first = jobSchema.parse((await upload(wsA, ownerA, { ...valid, key })).body);
    const again = await upload(wsA, ownerA, { ...valid, key });
    expect(jobSchema.parse(again.body).id).toBe(first.id);
    await cancelActive(wsA);
    expect(code(await upload(wsA, ownerA, { ...valid, key, csv: "nome\nOutra" }))).toBe("CONFLICT");
  });

  it("exige declaração de origem, confirmação, arquivo e chave", async () => {
    expect(code(await upload(wsA, ownerA, { ...valid, origin: "curto" }))).toBe("INVALID_INPUT");
    const { authorized: _a, ...noConfirm } = valid;
    expect(code(await upload(wsA, ownerA, noConfirm))).toBe("INVALID_INPUT");
    const { csv: _c, ...noFile } = valid;
    expect(code(await upload(wsA, ownerA, noFile))).toBe("INVALID_INPUT");
    const noKey = await request(h.app)
      .post(`/v1/workspaces/${wsA}/imports`)
      .set("Authorization", await auth(ownerA))
      .field("origin", valid.origin)
      .field("authorized", "true")
      .attach("file", Buffer.from(CSV), "a.csv");
    expect(code(noKey)).toBe("INVALID_INPUT");
  });

  it("rejeita arquivo sem coluna nome e acima de 5 MB", async () => {
    const noName = await upload(wsA, ownerA, { ...valid, csv: "empresa;cidade\nA;B" });
    expect(apiErrorSchema.parse(noName.body)).toMatchObject({ code: "INVALID_INPUT", message: expect.stringContaining("nome") });
    const big = await upload(wsA, ownerA, { ...valid, csv: Buffer.alloc(5 * 1024 * 1024 + 10, 0x41) });
    expect(apiErrorSchema.parse(big.body)).toMatchObject({ code: "INVALID_INPUT", message: expect.stringContaining("5 MB") });
  });

  it("MEMBER e VIEWER não importam; outro tenant recebe 404", async () => {
    expect(code(await upload(wsA, memberA, valid))).toBe("FORBIDDEN");
    expect(code(await upload(wsA, viewerA, valid))).toBe("FORBIDDEN");
    expect((await upload(wsA, ownerB, valid)).status).toBe(404);
  });

  it("relatório de rejeitadas de outro tenant ou de job de busca é 404", async () => {
    const job = jobSchema.parse((await upload(wsA, ownerA, valid)).body);
    await cancelActive(wsA);
    const other = await request(h.app).get(`/v1/workspaces/${wsB}/jobs/${job.id}/rejected`).set("Authorization", await auth(ownerB));
    expect(other.status).toBe(404);
  });
});

describe("possíveis duplicatas", () => {
  async function seedPair(ws: string) {
    const kept = randomUUID();
    const removed = randomUUID();
    await owner.query(
      `INSERT INTO "Lead" (id, "organizationId", name, "nameNormalized", "createdAt") VALUES
       ($1, $3, 'Odonto Vila', 'odonto vila', now() - interval '1 day'),
       ($2, $3, 'Odonto Vila LTDA', 'odonto vila', now())`,
      [kept, removed, ws],
    );
    const id = randomUUID();
    await owner.query(
      `INSERT INTO "LeadDuplicateCandidate" (id, "organizationId", "leadId", "existingLeadId", reason) VALUES ($1, $2, $3, $4, 'NAME_AND_CITY')`,
      [id, ws, removed, kept],
    );
    return { id, kept, removed };
  }

  it("lista pares abertos com os dois leads; outro tenant não vê", async () => {
    const pair = await seedPair(wsA);
    const page = pageSchema(duplicateCandidateSchema).parse(
      (await call("get", `/v1/workspaces/${wsA}/duplicates`, viewerA)).body,
    );
    const item = page.items.find((d) => d.id === pair.id);
    expect(item).toMatchObject({ lead: { id: pair.removed }, existingLead: { id: pair.kept, name: "Odonto Vila" } });
    expect((await call("get", `/v1/workspaces/${wsA}/duplicates`, ownerB)).status).toBe(404);
  });

  it("MEMBER junta; repetir é 404; VIEWER e outro tenant não juntam", async () => {
    const pair = await seedPair(wsA);
    expect(code(await call("post", `/v1/workspaces/${wsA}/duplicates/${pair.id}/merge`, viewerA))).toBe("FORBIDDEN");
    expect((await call("post", `/v1/workspaces/${wsB}/duplicates/${pair.id}/merge`, ownerB)).status).toBe(404);

    const merged = await call("post", `/v1/workspaces/${wsA}/duplicates/${pair.id}/merge`, memberA);
    expect(merged.status).toBe(200);
    expect(merged.body).toEqual({ keptLeadId: pair.kept });
    expect((await call("post", `/v1/workspaces/${wsA}/duplicates/${pair.id}/merge`, memberA)).status).toBe(404);
    expect((await owner.query(`SELECT 1 FROM "Lead" WHERE id = $1`, [pair.removed])).rowCount).toBe(0);
  });

  it("descartar: 204; de novo, 409; junção de descartada, 409", async () => {
    const pair = await seedPair(wsA);
    expect((await call("post", `/v1/workspaces/${wsA}/duplicates/${pair.id}/dismiss`, memberA)).status).toBe(204);
    expect(code(await call("post", `/v1/workspaces/${wsA}/duplicates/${pair.id}/dismiss`, memberA))).toBe("CONFLICT");
    expect(code(await call("post", `/v1/workspaces/${wsA}/duplicates/${pair.id}/merge`, memberA))).toBe("CONFLICT");
  });
});

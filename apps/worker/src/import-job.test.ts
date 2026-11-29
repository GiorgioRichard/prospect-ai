/** Job de importação de CSV (E04b) com PostgreSQL real. */
import { createHash, randomUUID } from "node:crypto";
import type { ImportInputRow, ImportJobPayload } from "@prospect-ai/contracts";
import { createPrismaClient, withUserContext, type PrismaClient } from "@prospect-ai/db";
import { loadTestDatabaseEnv, resetTestDatabase } from "@prospect-ai/db/testing";
import type { BusinessProvider } from "@prospect-ai/providers";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { csvExternalId } from "./import-job.js";
const noFetch = () => Promise.reject(new Error("sem rede nos testes"));
import { processNextJob } from "./worker.js";

const CAMPINAS = 3509502;
const env = loadTestDatabaseEnv();
const owner = new pg.Client({ connectionString: env.ownerUrl });
let prisma: PrismaClient;
let orgId: string;
let userId: string;

const noProvider: BusinessProvider = {
  search: () => Promise.reject(new Error("não deve consultar provedor")),
};
const deps = () => ({ prisma, provider: noProvider, pollMs: 50, lockSeconds: 60, retryBaseSeconds: 60, workerId: "w-import", suppressionKey: "test-suppression-key-0123456789abcdef", auditFetcher: noFetch });

function row(line: number, fields: Partial<ImportInputRow> & { name: string }): ImportInputRow {
  return {
    line,
    nameNormalized: fields.name.toLowerCase(),
    cnpj: null,
    website: null,
    domain: null,
    phone: null,
    email: null,
    street: null,
    houseNumber: null,
    district: null,
    postcode: null,
    municipalityId: null,
    niche: null,
    ...fields,
  };
}

async function enqueueImport(rows: ImportInputRow[], rejectedRows = 0): Promise<string> {
  const id = randomUUID();
  const payload: ImportJobPayload = {
    fileName: "empresas.csv",
    fileHash: createHash("sha256").update(id).digest("hex"),
    origin: "Planilha de clientes antigos da agência",
    encoding: "utf-8",
    delimiter: ";",
    totalRows: rows.length + rejectedRows,
    validRows: rows.length,
    rejectedRows,
    ignoredColumns: [],
    declaredBy: userId,
    declaredAt: new Date().toISOString(),
  };
  await owner.query(
    `INSERT INTO "Job" (id, "organizationId", type, "idempotencyKey", "payloadHash", payload, input, "createdBy")
     VALUES ($1, $2, 'CSV_IMPORT', $3, $4, $5, $6, $7)`,
    [id, orgId, randomUUID(), payload.fileHash, payload, JSON.stringify(rows), userId],
  );
  return id;
}

const jobRow = (id: string) => owner.query(`SELECT status, result, progress FROM "Job" WHERE id = $1`, [id]).then((r) => r.rows[0]);
const leads = () => withUserContext(prisma, userId, (tx) => tx.lead.findMany({ include: { sources: true }, orderBy: { name: "asc" } }));

beforeAll(async () => {
  prisma = createPrismaClient(env.appUrl);
  await owner.connect();
});

beforeEach(async () => {
  await resetTestDatabase(env.ownerUrl);
  orgId = randomUUID();
  userId = randomUUID();
  await owner.query(`INSERT INTO "Organization" (id, name) VALUES ($1, 'Agência')`, [orgId]);
  await owner.query(`INSERT INTO "Membership" ("organizationId", "userId", role) VALUES ($1, $2, 'ADMIN')`, [orgId, userId]);
});

afterAll(async () => {
  await prisma.$disconnect();
  await owner.end();
});

describe("importação de CSV no worker", () => {
  it("cria leads com fonte CSV, progresso e PARTIAL quando houve linhas rejeitadas", async () => {
    const jobId = await enqueueImport(
      [
        row(2, { name: "Clínica A", cnpj: "11222333000181", municipalityId: CAMPINAS, niche: "MEDICAL_CLINICS" }),
        row(3, { name: "Padaria B" }),
      ],
      1,
    );
    expect(await processNextJob(deps())).toBe("PARTIAL");
    expect(await jobRow(jobId)).toMatchObject({
      status: "PARTIAL",
      progress: { total: 2, processed: 2 },
      result: { created: 2, updated: 0, merged: 0 },
    });
    const all = await leads();
    expect(all.map((l) => l.name)).toEqual(["Clínica A", "Padaria B"]);
    expect(all[0]?.sources[0]).toMatchObject({ provider: "CSV", license: null, jobId });
    expect(all[1]?.municipalityId).toBeNull();
  });

  it("reimportar o mesmo arquivo atualiza em vez de duplicar", async () => {
    const rows = [row(2, { name: "Empresa X", domain: "x.com.br", website: "https://x.com.br/" })];
    await enqueueImport(rows);
    await processNextJob(deps());
    const second = await enqueueImport(rows);
    expect(await processNextJob(deps())).toBe("SUCCEEDED");
    expect((await jobRow(second)).result).toMatchObject({ created: 0, updated: 1 });
    expect(await leads()).toHaveLength(1);
  });

  it("CNPJ igual junta com lead de outra fonte, mesmo com nome e cidade diferentes", async () => {
    const existing = randomUUID();
    await owner.query(
      `INSERT INTO "Lead" (id, "organizationId", name, "nameNormalized", cnpj) VALUES ($1, $2, 'Nome OSM', 'nome osm', '11222333000181')`,
      [existing, orgId],
    );
    const jobId = await enqueueImport([
      row(2, { name: "Razão Social Diferente", cnpj: "11222333000181", phone: "+551932345678" }),
    ]);
    await processNextJob(deps());
    expect((await jobRow(jobId)).result).toMatchObject({ created: 0, merged: 1 });
    const [lead] = await leads();
    expect(lead).toMatchObject({ id: existing, name: "Nome OSM", phone: "+551932345678" });
    expect(lead?.sources.map((s) => s.provider)).toEqual(["CSV"]);
  });

  it("ID externo estável usa o identificador mais forte", () => {
    const base = row(2, { name: "A", municipalityId: CAMPINAS });
    expect(csvExternalId(base)).toBe(csvExternalId({ ...base, line: 99 }));
    expect(csvExternalId({ ...base, cnpj: "11222333000181" })).not.toBe(csvExternalId(base));
    expect(csvExternalId({ ...base, cnpj: "11222333000181", name: "Outro" })).toBe(
      csvExternalId({ ...base, cnpj: "11222333000181" }),
    );
  });

  it("entrada corrompida falha sem gravar nada", async () => {
    const jobId = await enqueueImport([]);
    await owner.query(`UPDATE "Job" SET input = '[{"line": "x"}]' WHERE id = $1`, [jobId]);
    expect(await processNextJob(deps())).toBe("FAILED");
    expect(await leads()).toHaveLength(0);
  });
});

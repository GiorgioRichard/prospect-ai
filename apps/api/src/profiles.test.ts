import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  apiErrorSchema,
  commercialProfileSchema,
  municipalityListSchema,
  pageSchema,
  workspaceSchema,
  type CommercialProfile,
  type Role,
} from "@prospect-ai/contracts";
import { createTestHarness, type TestHarness } from "./testing/harness.js";

const CAMPINAS = 3509502;
const SAO_PAULO = 3550308;
const RIO = 3304557;

let h: TestHarness;
const ownerA = randomUUID();
const adminA = randomUUID();
const memberA = randomUUID();
const viewerA = randomUUID();
const ownerB = randomUUID();
let wsA: string;
let wsB: string;

async function call(method: "get" | "post" | "patch" | "delete", path: string, userId: string, body?: object) {
  const req = request(h.app)[method](path).set("Authorization", `Bearer ${await h.token(userId)}`);
  return body === undefined ? req : req.send(body);
}

const code = (res: request.Response) => apiErrorSchema.parse(res.body).code;
const profilesPath = (ws: string) => `/v1/workspaces/${ws}/profiles`;
const validBody = (name = "Sites para clínicas") => ({
  name,
  services: ["WEBSITE", "SEO"],
  niches: ["MEDICAL_CLINICS", "DENTISTRY"],
  municipalityIds: [SAO_PAULO, CAMPINAS],
});

async function addMember(userId: string, role: Role) {
  const res = await call("post", `/v1/workspaces/${wsA}/members`, ownerA, { userId, role });
  expect(res.status).toBe(201);
}

beforeAll(async () => {
  h = await createTestHarness();
  wsA = workspaceSchema.parse((await call("post", "/v1/workspaces", ownerA, { name: "A" })).body).id;
  wsB = workspaceSchema.parse((await call("post", "/v1/workspaces", ownerB, { name: "B" })).body).id;
  await addMember(adminA, "ADMIN");
  await addMember(memberA, "MEMBER");
  await addMember(viewerA, "VIEWER");
});

afterAll(async () => {
  await h.close();
});

describe("perfis comerciais", () => {
  let created: CommercialProfile;

  it("OWNER cria perfil com serviços, nichos e cidades ordenadas", async () => {
    const res = await call("post", profilesPath(wsA), ownerA, validBody());
    expect(res.status).toBe(201);
    created = commercialProfileSchema.parse(res.body);
    expect(created).toMatchObject({
      name: "Sites para clínicas",
      services: ["WEBSITE", "SEO"],
      niches: ["MEDICAL_CLINICS", "DENTISTRY"],
      version: 0,
    });
    expect(created.regions.map((r) => `${r.name}/${r.uf}`)).toEqual(["Campinas/SP", "São Paulo/SP"]);
  });

  it("todos os papéis leem; MEMBER e VIEWER não escrevem", async () => {
    for (const user of [adminA, memberA, viewerA]) {
      const list = pageSchema(commercialProfileSchema).parse((await call("get", profilesPath(wsA), user)).body);
      expect(list.items.map((p) => p.id)).toEqual([created.id]);
    }
    for (const user of [memberA, viewerA]) {
      expect(code(await call("post", profilesPath(wsA), user, validBody("Outro")))).toBe("FORBIDDEN");
      expect(
        code(await call("patch", `${profilesPath(wsA)}/${created.id}`, user, { expectedVersion: 0, name: "x" })),
      ).toBe("FORBIDDEN");
      expect(code(await call("delete", `${profilesPath(wsA)}/${created.id}`, user))).toBe("FORBIDDEN");
    }
  });

  it("ADMIN edita; versão incrementa e cidades são substituídas", async () => {
    const res = await call("patch", `${profilesPath(wsA)}/${created.id}`, adminA, {
      expectedVersion: 0,
      name: "Sites e SEO",
      municipalityIds: [RIO],
    });
    expect(res.status).toBe(200);
    const updated = commercialProfileSchema.parse(res.body);
    expect(updated).toMatchObject({ name: "Sites e SEO", version: 1, services: ["WEBSITE", "SEO"] });
    expect(updated.regions).toEqual([{ id: RIO, name: "Rio de Janeiro", uf: "RJ" }]);
  });

  it("versão desatualizada retorna 409 e não altera nada", async () => {
    const res = await call("patch", `${profilesPath(wsA)}/${created.id}`, ownerA, { expectedVersion: 0, name: "Velho" });
    expect(code(res)).toBe("CONFLICT");
    const current = commercialProfileSchema.parse((await call("get", `${profilesPath(wsA)}/${created.id}`, ownerA)).body);
    expect(current).toMatchObject({ name: "Sites e SEO", version: 1 });
  });

  it("valida entrada: catálogo, listas vazias, cidade inexistente e nome duplicado", async () => {
    expect(code(await call("post", profilesPath(wsA), ownerA, { ...validBody("X"), services: ["TATTOO"] }))).toBe(
      "INVALID_INPUT",
    );
    expect(code(await call("post", profilesPath(wsA), ownerA, { ...validBody("X"), niches: [] }))).toBe(
      "INVALID_INPUT",
    );
    expect(code(await call("post", profilesPath(wsA), ownerA, { ...validBody("X"), municipalityIds: [9999999] }))).toBe(
      "INVALID_INPUT",
    );
    expect(code(await call("post", profilesPath(wsA), ownerA, validBody("Sites e SEO")))).toBe("CONFLICT");
  });

  it("isolamento: B não vê nem altera perfis de A (404)", async () => {
    const base = `${profilesPath(wsA)}/${created.id}`;
    for (const res of [
      await call("get", profilesPath(wsA), ownerB),
      await call("post", profilesPath(wsA), ownerB, validBody("Intruso")),
      await call("get", base, ownerB),
      await call("patch", base, ownerB, { expectedVersion: 1, name: "hack" }),
      await call("delete", base, ownerB),
      // Perfil de A acessado pelo workspace de B:
      await call("get", `${profilesPath(wsB)}/${created.id}`, ownerB),
    ]) {
      expect(res.status).toBe(404);
    }
  });

  it("OWNER remove perfil", async () => {
    expect((await call("delete", `${profilesPath(wsA)}/${created.id}`, ownerA)).status).toBe(204);
    expect((await call("get", `${profilesPath(wsA)}/${created.id}`, ownerA)).status).toBe(404);
  });
});

describe("busca de municípios", () => {
  it("encontra por prefixo sem acento e filtra por UF", async () => {
    const res = await call("get", "/v1/municipalities?query=sao%20pau&uf=sp", ownerA);
    const { items } = municipalityListSchema.parse(res.body);
    expect(items[0]).toEqual({ id: SAO_PAULO, name: "São Paulo", uf: "SP" });
    expect(items.every((m) => m.uf === "SP")).toBe(true);
  });

  it("prioriza o prefixo e também acha início de palavra", async () => {
    const { items } = municipalityListSchema.parse((await call("get", "/v1/municipalities?query=campinas&limit=50", ownerA)).body);
    expect(items[0]?.name).toBe("Campinas");
    expect(items.some((m) => m.name.includes(" Campinas") || m.name.startsWith("Campinas "))).toBe(true);
  });

  it("trata curingas do LIKE literalmente e exige autenticação", async () => {
    const { items } = municipalityListSchema.parse((await call("get", "/v1/municipalities?query=%25%25", ownerA)).body);
    expect(items).toEqual([]);
    expect((await request(h.app).get("/v1/municipalities?query=camp")).status).toBe(401);
    expect(code(await call("get", "/v1/municipalities?query=c", ownerA))).toBe("INVALID_INPUT");
  });
});

describe("consulta de municípios por código", () => {
  it("devolve nomes por código IBGE e valida a lista", async () => {
    const { items } = municipalityListSchema.parse(
      (await call("get", `/v1/municipalities/lookup?ids=${SAO_PAULO},${CAMPINAS},${CAMPINAS}`, ownerA)).body,
    );
    expect(items.map((m) => m.name)).toEqual(["Campinas", "São Paulo"]);
    expect(code(await call("get", "/v1/municipalities/lookup?ids=abc", ownerA))).toBe("INVALID_INPUT");
  });
});

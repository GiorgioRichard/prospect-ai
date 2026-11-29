import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  apiErrorSchema,
  appearanceSchema,
  workspaceSchema,
  type Role,
} from "@prospect-ai/contracts";
import { DEFAULT_APPEARANCE } from "@prospect-ai/domain";
import { createTestHarness, type TestHarness } from "./testing/harness.js";

let h: TestHarness;
const ownerA = randomUUID();
const adminA = randomUUID();
const memberA = randomUUID();
const ownerB = randomUUID();
let wsA: string;
let wsB: string;

async function call(method: "get" | "put" | "post", path: string, userId: string, body?: object) {
  const req = request(h.app)[method](path).set("Authorization", `Bearer ${await h.token(userId)}`);
  return body === undefined ? req : req.send(body);
}

const path = (ws: string) => `/v1/workspaces/${ws}/appearance`;
const custom = { ...DEFAULT_APPEARANCE, lightPrimary: "#1D4ED8", darkPrimary: "#8fb3ff" };

async function addMember(userId: string, role: Role) {
  expect(
    (await call("post", `/v1/workspaces/${wsA}/members`, ownerA, { userId, role })).status,
  ).toBe(201);
}

beforeAll(async () => {
  h = await createTestHarness();
  wsA = workspaceSchema.parse(
    (await call("post", "/v1/workspaces", ownerA, { name: "A" })).body,
  ).id;
  wsB = workspaceSchema.parse(
    (await call("post", "/v1/workspaces", ownerB, { name: "B" })).body,
  ).id;
  await addMember(adminA, "ADMIN");
  await addMember(memberA, "MEMBER");
});

afterAll(async () => {
  await h.close();
});

describe("aparência do workspace", () => {
  it("sem cores salvas devolve o padrão", async () => {
    const res = await call("get", path(wsA), memberA);
    expect(res.status).toBe(200);
    expect(appearanceSchema.parse(res.body)).toEqual({
      colors: DEFAULT_APPEARANCE,
      isDefault: true,
      updatedAt: null,
    });
  });

  it("admin salva; cores voltam em minúsculas e membros leem", async () => {
    const put = await call("put", path(wsA), adminA, custom);
    expect(put.status).toBe(200);
    const saved = appearanceSchema.parse(put.body);
    expect(saved.isDefault).toBe(false);
    expect(saved.colors.lightPrimary).toBe("#1d4ed8");
    const get = appearanceSchema.parse((await call("get", path(wsA), memberA)).body);
    expect(get.colors).toEqual(saved.colors);
  });

  it("membro comum não salva", async () => {
    const res = await call("put", path(wsA), memberA, DEFAULT_APPEARANCE);
    expect(res.status).toBe(403);
    expect(apiErrorSchema.parse(res.body).code).toBe("FORBIDDEN");
  });

  it("contraste insuficiente é recusado com o campo e a razão", async () => {
    const res = await call("put", path(wsA), ownerA, {
      ...DEFAULT_APPEARANCE,
      lightPrimary: "#fdba74",
    });
    expect(res.status).toBe(422);
    const err = apiErrorSchema.parse(res.body);
    expect(err.code).toBe("INVALID_INPUT");
    expect(err.message).toMatch(/Contraste insuficiente/);
    const details = err.details as { path: string; ratio: number }[];
    expect(details.every((d) => d.path === "lightPrimary" && d.ratio < 4.5)).toBe(true);
  });

  it("cor fora de #RRGGBB e campos extras são recusados", async () => {
    for (const body of [
      { ...DEFAULT_APPEARANCE, lightPrimary: "red" },
      { ...DEFAULT_APPEARANCE, lightPrimary: "#000;}*{x:y" },
      { ...DEFAULT_APPEARANCE, css: "body{}" },
      { lightPrimary: "#000000" },
    ]) {
      expect((await call("put", path(wsA), ownerA, body)).status).toBe(422);
    }
  });

  it("dois workspaces: B não lê nem grava A", async () => {
    expect((await call("get", path(wsA), ownerB)).status).toBe(404);
    expect((await call("put", path(wsA), ownerB, DEFAULT_APPEARANCE)).status).toBe(404);
    const b = appearanceSchema.parse((await call("get", path(wsB), ownerB)).body);
    expect(b.isDefault).toBe(true);
  });
});

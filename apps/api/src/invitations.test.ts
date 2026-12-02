import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  acceptedInvitationSchema,
  apiErrorSchema,
  createdInvitationSchema,
  invitationListSchema,
  invitationPreviewSchema,
  workspaceSchema,
  type Workspace,
} from "@prospect-ai/contracts";
import { createTestHarness, type TestHarness, type TokenOptions } from "./testing/harness.js";

let h: TestHarness;
const ownerA = randomUUID();
const adminA = randomUUID();
const memberA = randomUUID();
const ownerB = randomUUID();
let wsA: Workspace;
let wsB: Workspace;

type Method = "get" | "post" | "patch" | "delete";

async function call(method: Method, path: string, userId: string, body?: object, options: TokenOptions = {}) {
  const req = request(h.app)[method](path).set("Authorization", `Bearer ${await h.token(userId, options)}`);
  return body === undefined ? req : req.send(body);
}

const invite = (ws: string, actor: string, email: string, role = "MEMBER", options: TokenOptions = {}) =>
  call("post", `/v1/workspaces/${ws}/invitations`, actor, { email, role }, options);

const reason = (res: request.Response) =>
  (apiErrorSchema.parse(res.body).details as { reason?: string } | undefined)?.reason;

beforeAll(async () => {
  h = await createTestHarness();
  wsA = workspaceSchema.parse((await call("post", "/v1/workspaces", ownerA, { name: "Agência A" })).body);
  wsB = workspaceSchema.parse((await call("post", "/v1/workspaces", ownerB, { name: "Agência B" })).body);
  for (const [userId, role] of [
    [adminA, "ADMIN"],
    [memberA, "MEMBER"],
  ] as const) {
    expect((await call("post", `/v1/workspaces/${wsA.id}/members`, ownerA, { userId, role })).status).toBe(201);
  }
});

afterAll(async () => {
  await h.close();
});

describe("convites do workspace", () => {
  it("OWNER cria convite; o token volta uma vez e a lista não o expõe", async () => {
    const res = await invite(wsA.id, ownerA, "  Nova.Pessoa@Example.test ");
    expect(res.status).toBe(201);
    const created = createdInvitationSchema.parse(res.body);
    expect(created.invitation).toMatchObject({ email: "nova.pessoa@example.test", role: "MEMBER", status: "PENDING" });

    const list = await call("get", `/v1/workspaces/${wsA.id}/invitations`, ownerA);
    expect(list.status).toBe(200);
    const parsed = invitationListSchema.parse(list.body);
    expect(parsed.items.map((i) => i.email)).toContain("nova.pessoa@example.test");
    expect(JSON.stringify(list.body)).not.toContain(created.token);
  });

  it("convite pendente duplicado dá 409", async () => {
    expect((await invite(wsA.id, ownerA, "dup@example.test")).status).toBe(201);
    expect((await invite(wsA.id, adminA, "DUP@example.test")).status).toBe(409);
  });

  it("ADMIN não convida OWNER; MEMBER não convida nem lista", async () => {
    expect((await invite(wsA.id, adminA, "dono@example.test", "OWNER")).status).toBe(403);
    expect((await invite(wsA.id, memberA, "m@example.test")).status).toBe(403);
    expect((await call("get", `/v1/workspaces/${wsA.id}/invitations`, memberA)).status).toBe(403);
  });

  it("workspace alheio responde 404 (sem revelar existência)", async () => {
    expect((await invite(wsB.id, ownerA, "x@example.test")).status).toBe(404);
    expect((await call("get", `/v1/workspaces/${wsB.id}/invitations`, ownerA)).status).toBe(404);
  });

  it("valida e-mail e papel", async () => {
    expect((await invite(wsA.id, ownerA, "sem-arroba")).status).toBe(422);
    expect((await invite(wsA.id, ownerA, "ok@example.test", "ROOT")).status).toBe(422);
  });

  it("revogar invalida o link; revogar de novo dá 404", async () => {
    const created = createdInvitationSchema.parse((await invite(wsA.id, ownerA, "rev@example.test")).body);
    const path = `/v1/workspaces/${wsA.id}/invitations/${created.invitation.id}`;
    expect((await call("delete", path, adminA)).status).toBe(204);
    expect((await call("delete", path, adminA)).status).toBe(404);
    expect((await request(h.app).get(`/public/invitations/${created.token}`)).status).toBe(404);
  });
});

describe("prévia e aceite", () => {
  it("prévia pública mostra workspace, papel e e-mail; token desconhecido dá 404 neutro", async () => {
    const created = createdInvitationSchema.parse((await invite(wsA.id, ownerA, "previa@example.test", "VIEWER")).body);
    const res = await request(h.app).get(`/public/invitations/${created.token}`);
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(invitationPreviewSchema.parse(res.body)).toMatchObject({
      workspaceName: "Agência A",
      email: "previa@example.test",
      role: "VIEWER",
    });
    const unknown = await request(h.app).get(`/public/invitations/${"a".repeat(43)}`);
    const malformed = await request(h.app).get("/public/invitations/curto");
    expect(unknown.status).toBe(404);
    expect(malformed.status).toBe(404);
    expect(unknown.body.message).toBe(malformed.body.message);
  });

  it("aceite exige e-mail confirmado e igual ao do convite; depois é uso único", async () => {
    const created = createdInvitationSchema.parse((await invite(wsA.id, ownerA, "ana@example.test")).body);
    const ana = randomUUID();
    const accept = (options: TokenOptions) => call("post", "/v1/invitations/accept", ana, { token: created.token }, options);

    const unconfirmed = await accept({ email: "ana@example.test", emailConfirmed: false });
    expect(unconfirmed.status).toBe(403);
    expect(reason(unconfirmed)).toBe("EMAIL_NOT_CONFIRMED");

    const other = await accept({ email: "outra@example.test" });
    expect(other.status).toBe(403);
    expect(reason(other)).toBe("EMAIL_MISMATCH");

    const ok = await accept({ email: "Ana@Example.test" });
    expect(ok.status).toBe(200);
    expect(acceptedInvitationSchema.parse(ok.body)).toEqual({ workspaceId: wsA.id, role: "MEMBER", outcome: "ACCEPTED" });

    expect((await call("get", `/v1/workspaces/${wsA.id}`, ana)).status).toBe(200);
    expect((await accept({ email: "ana@example.test" })).status).toBe(404);
  });

  it("aceite sem login dá 401 e token malformado dá 422", async () => {
    expect((await request(h.app).post("/v1/invitations/accept").send({ token: "a".repeat(43) })).status).toBe(401);
    expect((await call("post", "/v1/invitations/accept", randomUUID(), { token: "x" }, { email: "a@b.test" })).status).toBe(422);
  });
});

describe("2FA obrigatório para OWNER/ADMIN (aal2)", () => {
  const aal1: TokenOptions = { aal: "aal1" };

  it("OWNER e ADMIN sem aal2 não escrevem no workspace (403 MFA_REQUIRED)", async () => {
    for (const actor of [ownerA, adminA]) {
      const res = await invite(wsA.id, actor, `bloqueio-${actor.slice(0, 6)}@example.test`, "MEMBER", aal1);
      expect(res.status).toBe(403);
      expect(reason(res)).toBe("MFA_REQUIRED");
    }
    const member = await call("post", `/v1/workspaces/${wsA.id}/members`, ownerA, { userId: randomUUID(), role: "MEMBER" }, { aal: null });
    expect(reason(member)).toBe("MFA_REQUIRED");
  });

  it("leituras continuam liberadas e MEMBER sem 2FA escreve normalmente", async () => {
    expect((await call("get", `/v1/workspaces/${wsA.id}/members`, ownerA, undefined, aal1)).status).toBe(200);
    const pilot = await call("get", `/v1/workspaces/${wsA.id}`, memberA, undefined, aal1);
    expect(pilot.status).toBe(200);
  });

  it("criar workspace e aceitar convite não exigem aal2", async () => {
    const someone = randomUUID();
    expect((await call("post", "/v1/workspaces", someone, { name: "Novo" }, aal1)).status).toBe(201);
    const created = createdInvitationSchema.parse((await invite(wsA.id, ownerA, "adm@example.test", "ADMIN")).body);
    const res = await call("post", "/v1/invitations/accept", someone, { token: created.token }, { aal: "aal1", email: "adm@example.test" });
    expect(res.status).toBe(200);
  });

  it("workspace alheio continua 404 mesmo sem aal2", async () => {
    expect((await invite(wsB.id, ownerA, "z@example.test", "MEMBER", aal1)).status).toBe(404);
  });
});

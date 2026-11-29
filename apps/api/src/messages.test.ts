import { randomUUID } from "node:crypto";
import { loadTestDatabaseEnv } from "@prospect-ai/db/testing";
import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  apiErrorSchema,
  followUpSchema,
  leadContactStatusSchema,
  leadEventSchema,
  messageSchema,
  pageSchema,
  suppressionSchema,
  templateSchema,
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
let emailTemplate: { id: string; version: number };
let whatsTemplate: { id: string; version: number };

async function call(method: "get" | "post" | "patch", path: string, userId: string, body?: object, key?: string) {
  let req = request(h.app)[method](path).set("Authorization", `Bearer ${await h.token(userId)}`);
  if (key) req = req.set("Idempotency-Key", key);
  return body === undefined ? req : req.send(body);
}
const code = (res: request.Response) => apiErrorSchema.parse(res.body).code;
const W = () => `/v1/workspaces/${wsA}`;
const future = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

async function lead(name: string, fields: { email?: string | null; phone?: string | null; stage?: string } = {}) {
  const id = randomUUID();
  await owner.query(
    `INSERT INTO "Lead" (id, "organizationId", name, "nameNormalized", email, phone, stage, website, domain)
     VALUES ($1, $2, $3, lower($3), $4, $5, $6, 'https://clinica.com.br', 'clinica.com.br')`,
    [id, wsA, name, fields.email ?? null, fields.phone ?? null, fields.stage ?? "NEW"],
  );
  return id;
}

const draft = async (leadId: string, t = emailTemplate, userId = memberA) =>
  call("post", `${W()}/leads/${leadId}/messages`, userId, { templateId: t.id, templateVersion: t.version });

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
  const e = await call("post", `${W()}/message-templates`, ownerA, {
    name: "Primeiro contato",
    channel: "EMAIL",
    subject: "Sobre o site da {{empresa}}",
    body: "Olá, equipe da {{empresa}}!\n[[Vi alguns pontos no {{site}}:\n{{pontos_de_atencao}}\n]]\nPosso ajudar?",
  });
  expect(e.status).toBe(201);
  emailTemplate = templateSchema.parse(e.body);
  whatsTemplate = templateSchema.parse(
    (await call("post", `${W()}/message-templates`, ownerA, { name: "Zap", channel: "WHATSAPP", body: "Oi, {{empresa}} de {{cidade}}!" })).body,
  );
});

afterAll(async () => {
  await owner.end();
  await h.close();
});

describe("templates", () => {
  it("MEMBER não gerencia; campo desconhecido 422; editar cria nova versão", async () => {
    expect((await call("post", `${W()}/message-templates`, memberA, { name: "X", channel: "EMAIL", body: "Oi" })).status).toBe(403);
    expect((await call("post", `${W()}/message-templates`, ownerA, { name: "Y", channel: "EMAIL", body: "Oi {{telefone}}" })).status).toBe(422);
    const t = templateSchema.parse((await call("post", `${W()}/message-templates`, ownerA, { name: "V", channel: "EMAIL", body: "v1" })).body);
    const v2 = await call("patch", `${W()}/message-templates/${t.id}`, ownerA, { expectedVersion: 1, body: "v2" });
    expect(templateSchema.parse(v2.body)).toMatchObject({ version: 2, body: "v2" });
    expect((await call("patch", `${W()}/message-templates/${t.id}`, ownerA, { expectedVersion: 1, body: "v3" })).status).toBe(409);
  });
});

describe("mensagens (envio manual)", () => {
  it("rascunho omite trecho sem dados; confirmação registra, move para Contatado e agenda follow-up (idempotente)", async () => {
    const id = await lead("Clínica Alfa", { email: "Contato@Alfa.com.br" });
    const res = await draft(id);
    expect(res.status).toBe(201);
    const msg = messageSchema.parse(res.body);
    expect(msg).toMatchObject({ status: "DRAFT", recipient: "contato@alfa.com.br", subject: "Sobre o site da Clínica Alfa" });
    expect(msg.body).toBe("Olá, equipe da Clínica Alfa!\nPosso ajudar?"); // sem evidências aprovadas: trecho omitido
    expect(msg.composeUrl.startsWith("mailto:contato%40alfa.com.br?")).toBe(true);

    const key = `confirm-${randomUUID()}`;
    const body = { channel: "EMAIL", followUpAt: future(3) };
    const first = await call("post", `${W()}/messages/${msg.id}/confirm`, memberA, body, key);
    expect(first.status).toBe(200);
    expect(messageSchema.parse(first.body).status).toBe("SENT");
    const again = await call("post", `${W()}/messages/${msg.id}/confirm`, memberA, body, key);
    expect(again.status).toBe(200);
    expect((await call("post", `${W()}/messages/${msg.id}/confirm`, memberA, body, `confirm-${randomUUID()}`)).status).toBe(409);

    const events = pageSchema(leadEventSchema).parse((await call("get", `${W()}/leads/${id}/events`, viewerA)).body).items;
    expect(events.map((e) => e.type).sort()).toEqual(["MESSAGE_SENT", "STAGE_CHANGED"]);
    expect((await owner.query(`SELECT stage FROM "Lead" WHERE id = $1`, [id])).rows[0].stage).toBe("CONTACTED");
    const followUps = z_items((await call("get", `${W()}/follow-ups?leadId=${id}`, viewerA)).body);
    expect(followUps).toHaveLength(1);
  });

  it("campo obrigatório ausente impede o rascunho; sem contato do canal 422", async () => {
    const semCidade = await lead("Sem cidade", { phone: "11987654321" });
    const res = await draft(semCidade, whatsTemplate);
    expect(res.status).toBe(422);
    expect(apiErrorSchema.parse(res.body).details).toEqual({ missing: ["cidade"] });
    const semEmail = await lead("Sem email", { phone: "11987654321" });
    expect((await draft(semEmail)).status).toBe(422);
  });

  it("VIEWER 403; lead de outro workspace 404", async () => {
    const id = await lead("RBAC", { email: "rbac@x.com.br" });
    expect((await draft(id, emailTemplate, viewerA)).status).toBe(403);
    expect((await call("post", `/v1/workspaces/${wsB}/leads/${id}/messages`, ownerB, { templateId: emailTemplate.id, templateVersion: 1 })).status).toBe(
      404,
    );
  });
});

const z_items = (body: unknown) => (body as { items: unknown[] }).items.map((i) => followUpSchema.parse(i));

describe("opt-out bloqueia contato (aceite do E09)", () => {
  it("opt-out do lead bloqueia rascunho, confirmação e follow-up, cancela pendentes e registra no histórico", async () => {
    const id = await lead("Clínica Beta", { email: "beta@clinica.com.br", phone: "(11) 98888-7777" });
    const msg = messageSchema.parse((await draft(id)).body);
    const fu = followUpSchema.parse((await call("post", `${W()}/leads/${id}/follow-ups`, memberA, { dueAt: future(2) })).body);

    const optOut = await call("post", `${W()}/leads/${id}/opt-out`, memberA, { reason: "OPT_OUT_REQUEST" });
    expect(optOut.status).toBe(201);
    expect(leadContactStatusSchema.parse(optOut.body)).toEqual({ suppressed: true, channels: ["EMAIL", "PHONE"] });

    const blocked = await draft(id);
    expect([blocked.status, code(blocked)]).toEqual([409, "CONFLICT"]);
    const confirm = await call("post", `${W()}/messages/${msg.id}/confirm`, memberA, { channel: "EMAIL" }, `c-${randomUUID()}`);
    expect(confirm.status).toBe(409);
    expect((await call("post", `${W()}/leads/${id}/follow-ups`, memberA, { dueAt: future(2) })).status).toBe(409);
    expect((await owner.query(`SELECT status, "cancelReason" FROM "FollowUp" WHERE id = $1`, [fu.id])).rows[0]).toEqual({
      status: "CANCELED",
      cancelReason: "SUPPRESSED",
    });
    const events = pageSchema(leadEventSchema).parse((await call("get", `${W()}/leads/${id}/events`, viewerA)).body).items;
    expect(events[0]?.type).toBe("OPT_OUT");
    // O contato em claro não fica guardado.
    const stored = await owner.query(`SELECT "contactHash" FROM "Suppression" WHERE "organizationId" = $1`, [wsA]);
    expect(stored.rows.every((r) => /^[0-9a-f]{64}$/.test(r.contactHash))).toBe(true);
  });

  it("supressão avulsa vale para lead criado depois, de qualquer fonte e formato", async () => {
    const s = await call("post", `${W()}/suppression`, memberA, { channel: "PHONE", contact: "+55 (21) 97777-6666" });
    expect(s.status).toBe(201);
    expect((await call("post", `${W()}/suppression`, memberA, { channel: "PHONE", contact: "21977776666" })).body).toMatchObject({ created: false });
    const id = await lead("Chegou depois", { phone: "5521977776666" });
    expect(leadContactStatusSchema.parse((await call("get", `${W()}/leads/${id}/contact-status`, viewerA)).body)).toEqual({
      suppressed: true,
      channels: ["PHONE"],
    });
    expect((await draft(id, whatsTemplate)).status).toBe(409);
    const list = pageSchema(suppressionSchema).parse((await call("get", `${W()}/suppressions`, viewerA)).body);
    expect(JSON.stringify(list)).not.toContain("97777");
    expect((await call("post", `${W()}/suppression`, viewerA, { channel: "EMAIL", contact: "a@b.com" })).status).toBe(403);
    expect((await call("post", `${W()}/suppression`, memberA, { channel: "EMAIL", contact: "invalido" })).status).toBe(422);
    // Outro workspace não é afetado.
    expect(pageSchema(suppressionSchema).parse((await call("get", `/v1/workspaces/${wsB}/suppressions`, ownerB)).body).items).toEqual([]);
  });

  it("lead que respondeu tem follow-ups cancelados", async () => {
    const id = await lead("Respondeu", { email: "r@x.com.br", stage: "CONTACTED" });
    const fu = followUpSchema.parse((await call("post", `${W()}/leads/${id}/follow-ups`, memberA, { dueAt: future(1) })).body);
    const version = (await owner.query(`SELECT version FROM "Lead" WHERE id = $1`, [id])).rows[0].version as number;
    expect((await call("patch", `${W()}/leads/${id}/stage`, memberA, { stage: "REPLIED", expectedVersion: version })).status).toBe(200);
    expect((await owner.query(`SELECT status FROM "FollowUp" WHERE id = $1`, [fu.id])).rows[0].status).toBe("CANCELED");
  });
});

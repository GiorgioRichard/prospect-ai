import { randomUUID } from "node:crypto";
import { test as base, expect, type BrowserContext, type Page } from "@playwright/test";
import pg from "pg";
import { E2E } from "./env";

export interface TestUser {
  readonly id: string;
  readonly email: string;
  readonly token: string;
}

export interface SignInOptions {
  readonly email?: string;
  /** Nível da sessão (padrão aal2: as suítes antigas agem como OWNER, que exige 2FA — ADR-014). */
  readonly aal?: "aal1" | "aal2";
}

/** Cria uma sessão no Supabase falso e grava o cookie no formato do @supabase/ssr. */
export async function signIn(context: BrowserContext, sub: string = randomUUID(), options: SignInOptions = {}): Promise<TestUser> {
  const res = await fetch(`${E2E.authUrl}/test/session`, {
    method: "POST",
    body: JSON.stringify({ sub, ...options }),
  });
  const data = (await res.json()) as { session: { access_token: string; user: { email: string } }; cookieName: string; cookieValue: string };
  await context.addCookies([
    { name: data.cookieName, value: data.cookieValue, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" },
  ]);
  return { id: sub, email: data.session.user.email, token: data.session.access_token };
}

/** Chamada direta à API (para preparar cenário mais rápido que pela tela). */
export async function api<T = unknown>(user: TestUser, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${E2E.apiUrl}${path}`, {
    method,
    headers: { Authorization: `Bearer ${user.token}`, "Content-Type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text}`);
  return (text ? JSON.parse(text) : null) as T;
}

/** Acesso direto ao banco de testes (dono): só para semear dados que a tela não cria (ex.: evidências). */
export async function sql<T extends pg.QueryResultRow = pg.QueryResultRow>(text: string, params: unknown[] = []) {
  const client = new pg.Client({ connectionString: E2E.ownerDatabaseUrl() });
  await client.connect();
  try {
    return await client.query<T>(text, params);
  } finally {
    await client.end();
  }
}

export const SAO_PAULO = 3550308;

export interface Workspace {
  readonly id: string;
  readonly base: string;
}

/** Usuário logado com workspace e perfil (dentistas em São Paulo). */
export const test = base.extend<{ user: TestUser; workspace: Workspace; profileId: string }>({
  user: async ({ context }, use) => {
    await use(await signIn(context));
  },
  workspace: async ({ user }, use) => {
    const ws = await api<{ id: string }>(user, "POST", "/v1/workspaces", { name: `E2E ${randomUUID().slice(0, 8)}` });
    await use({ id: ws.id, base: `/w/${ws.id}` });
  },
  profileId: async ({ user, workspace }, use) => {
    const p = await api<{ id: string }>(user, "POST", `/v1/workspaces/${workspace.id}/profiles`, {
      name: "Dentistas SP",
      services: ["WEBSITE", "SEO"],
      niches: ["DENTISTRY"],
      municipalityIds: [SAO_PAULO],
    });
    await use(p.id);
  },
});

export { expect };

/** Insere um lead do workspace e devolve o id. */
export async function seedLead(workspaceId: string, fields: Record<string, string | number | null> = {}) {
  const id = randomUUID();
  const data = {
    name: "Clínica Teste",
    niche: "DENTISTRY",
    municipalityId: SAO_PAULO,
    website: "https://clinica.example",
    domain: "clinica.example",
    ...fields,
  };
  const cols = Object.keys(data);
  await sql(
    `INSERT INTO "Lead" (id, "organizationId", "nameNormalized", ${cols.map((c) => `"${c}"`).join(", ")})
     VALUES ($1, $2, lower($3), ${cols.map((_, i) => `$${i + 3}`).join(", ")})`,
    [id, workspaceId, ...Object.values(data)],
  );
  return id;
}

/** Evidência de auditoria (a auditoria real não alcança sites locais: SSRF bloqueado de propósito). */
export async function seedEvidence(workspaceId: string, leadId: string, signal: string, value: object, status = "DETECTED") {
  const id = randomUUID();
  await sql(
    `INSERT INTO "Evidence" (id, "organizationId", "leadId", "signalCode", "sourceUrl", "observedValue", status, "methodologyVersion", "observedAt", "expiresAt")
     VALUES ($1, $2, $3, $4, 'https://clinica.example/', $5, $6, 'audit-http-v1', now() - interval '1 hour', now() + interval '29 days')`,
    [id, workspaceId, leadId, signal, value, status],
  );
  return id;
}

/** Espera o worker concluir o job mais recente do workspace. */
export async function waitForJobs(workspaceId: string) {
  await expect
    .poll(
      async () =>
        (await sql<{ n: number }>(`SELECT count(*)::int AS n FROM "Job" WHERE "organizationId" = $1 AND status IN ('QUEUED','RUNNING')`, [workspaceId]))
          .rows[0]?.n,
      { timeout: 60_000 },
    )
    .toBe(0);
}

/** Página sem rolagem horizontal (mobile). */
export async function hasNoHorizontalScroll(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
}

/**
 * Espera as animações de entrada (finitas) terminarem antes de medir contraste: no meio do
 * fade-in o texto ainda está com opacidade parcial. Animações infinitas (pontos "ao vivo",
 * esqueletos) são ignoradas.
 */
export async function settleAnimations(page: Page) {
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .filter((a) => a.effect?.getTiming().iterations !== Infinity)
      .every((a) => a.playState !== "running"),
  );
}

/** Último "e-mail" do Supabase falso para o endereço (confirmação de cadastro ou recuperação). */
export async function lastMail(email: string): Promise<{ type: string; token_hash: string }> {
  const res = await fetch(`${E2E.authUrl}/test/mail?email=${encodeURIComponent(email)}`);
  if (!res.ok) throw new Error(`nenhum e-mail para ${email}`);
  return (await res.json()) as { type: string; token_hash: string };
}

/** Código TOTP atual para o segredo (faz o papel do app autenticador). */
export async function totpCode(secret: string): Promise<string> {
  const res = await fetch(`${E2E.authUrl}/test/totp?secret=${encodeURIComponent(secret)}`);
  return ((await res.json()) as { code: string }).code;
}

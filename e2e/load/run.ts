/**
 * Teste de carga (E11b; SRS: p95 de listagem < 500 ms em ambiente piloto).
 * Semeia o cenário do piloto no banco de TESTES (apaga dados!), sobe a API real em processo
 * e mede as rotas de listagem com autocannon. Uso: `npm run test:load` (LOAD_LEADS=5000 para estresse).
 *
 * O autocannon não publica p95; reportamos p97,5 (mais conservador): se p97,5 < 500 ms, p95 também é.
 */
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import type { AddressInfo } from "node:net";
import autocannon from "autocannon";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import pg from "pg";
import { createApp } from "../../apps/api/src/app.js";
import { createJwtVerifier } from "../../apps/api/src/auth.js";
import { createPrismaClient } from "@prospect-ai/db";
import { resetTestDatabase } from "@prospect-ai/db/testing";

if (existsSync(".env")) process.loadEnvFile(".env");
const LEADS = Number(process.env.LOAD_LEADS ?? 300);
const CONNECTIONS = Number(process.env.LOAD_CONNECTIONS ?? 10);
const DURATION = Number(process.env.LOAD_SECONDS ?? 10);
/** LOAD_KEEP=1 mantém os dados semeados no fim (para EXPLAIN ANALYZE); o próximo teste apaga de novo. */
const KEEP = process.env.LOAD_KEEP === "1";
const TARGET_MS = 500;
const ownerUrl = process.env.TEST_DATABASE_URL;
const appUrl = process.env.TEST_APP_DATABASE_URL;
if (!ownerUrl || !appUrl) throw new Error("TEST_DATABASE_URL e TEST_APP_DATABASE_URL são obrigatórias");

const SP = 3550308;
const SIGNALS = ["SITE_REACHABLE", "HTTPS_VALID", "HTTP_TO_HTTPS_REDIRECT", "MOBILE_VIEWPORT", "SEO_TITLE"];
const STAGES = ["NEW", "NEW", "NEW", "CONTACTED", "REPLIED", "INTERESTED", "WON", "LOST"];

async function seed(owner: pg.Client, userId: string) {
  const org = randomUUID();
  await owner.query(`INSERT INTO "Organization" (id, name) VALUES ($1, 'Carga')`, [org]);
  await owner.query(`INSERT INTO "Membership" ("organizationId", "userId", role) VALUES ($1, $2, 'OWNER')`, [org, userId]);
  const profile = randomUUID();
  await owner.query(
    `INSERT INTO "CommercialProfile" (id, "organizationId", name, services, niches, "createdBy", "updatedBy")
     VALUES ($1, $2, 'Dentistas SP', '{WEBSITE,SEO}', '{DENTISTRY}', $3, $3)`,
    [profile, org, userId],
  );
  await owner.query(`INSERT INTO "ProfileRegion" ("organizationId", "profileId", "municipalityId") VALUES ($1, $2, $3)`, [org, profile, SP]);

  // Leads, evidências (metade aprovadas, metade pendentes) e eventos de pipeline em lote.
  await owner.query(
    `INSERT INTO "Lead" (id, "organizationId", name, "nameNormalized", niche, "municipalityId", website, domain, phone, stage, "createdAt", "updatedAt")
     SELECT gen_random_uuid(), $1, 'Empresa ' || g, 'empresa ' || g, 'DENTISTRY', $2, 'https://e' || g || '.example', 'e' || g || '.example',
            '+55119' || lpad(g::text, 8, '0'), ($3::text[])[1 + g % array_length($3::text[], 1)], now() - (g || ' minutes')::interval, now()
       FROM generate_series(1, $4) g`,
    [org, SP, STAGES, LEADS],
  );
  await owner.query(
    `INSERT INTO "Evidence" (id, "organizationId", "leadId", "signalCode", "observedValue", status, "methodologyVersion", "observedAt", "expiresAt")
     SELECT gen_random_uuid(), l."organizationId", l.id, s, jsonb_build_object('valid', random() > 0.5, 'present', random() > 0.5, 'reachable', true, 'redirects', random() > 0.5),
            CASE WHEN random() > 0.5 THEN 'HUMAN_VERIFIED' ELSE 'DETECTED' END, 'audit-http-v1', now() - interval '1 day', now() + interval '29 days'
       FROM "Lead" l CROSS JOIN unnest($2::text[]) s WHERE l."organizationId" = $1`,
    [org, SIGNALS],
  );
  await owner.query(
    `INSERT INTO "LeadEvent" (id, "organizationId", "leadId", "actorId", type, payload)
     SELECT gen_random_uuid(), "organizationId", id, $2, 'STAGE_CHANGED', jsonb_build_object('from', 'NEW', 'to', stage, 'lostReason', CASE WHEN stage = 'LOST' THEN 'NO_BUDGET' END, 'note', null)
       FROM "Lead" WHERE "organizationId" = $1 AND stage <> 'NEW'`,
    [org, userId],
  );

  // Radar da semana com até 200 itens.
  const job = randomUUID();
  const run = randomUUID();
  await owner.query(
    `INSERT INTO "Job" (id, "organizationId", type, "idempotencyKey", "payloadHash", payload, "createdBy", status) VALUES ($1, $2, 'RADAR', 'carga', repeat('0', 64), '{}', $3, 'SUCCEEDED')`,
    [job, org, userId],
  );
  await owner.query(
    `INSERT INTO "RadarRun" (id, "organizationId", "profileId", "weekStart", trigger, "jobId", "methodologyVersion", "createdBy", "itemCount", candidates, "completedAt")
     VALUES ($1, $2, $3, date_trunc('week', now())::date, 'MANUAL', $4, 'score-v1-proposed', $5, LEAST($6, 200), $6, now())`,
    [run, org, profile, job, userId, LEADS],
  );
  await owner.query(
    `INSERT INTO "RadarItem" (id, "organizationId", "runId", "leadId", rank, service, points, "scoreClass", coverage, confidence, factors, "evidenceIds", action, services)
     SELECT gen_random_uuid(), $1, $2, id, row_number() OVER (ORDER BY id), 'SEO', 60, 'B', 0.85, 'HIGH', '{}', '{}', 'PREPARE_DIAGNOSTIC', '[]'
       FROM (SELECT id FROM "Lead" WHERE "organizationId" = $1 ORDER BY id LIMIT 200) t`,
    [org, run],
  );
  await owner.query(
    `INSERT INTO "PilotPlan" (id, "organizationId", name, segments, "municipalityIds", "startDate", "endDate", "createdBy")
     VALUES (gen_random_uuid(), $1, 'Piloto de carga', '{DENTISTRY}', $2, current_date - 30, current_date + 30, $3)`,
    [org, [SP], userId],
  );
  const lead = (await owner.query<{ id: string }>(`SELECT id FROM "Lead" WHERE "organizationId" = $1 LIMIT 1`, [org])).rows[0]?.id ?? "";
  return { org, run, lead };
}

async function main() {
  await resetTestDatabase(ownerUrl as string);
  const owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  const userId = randomUUID();
  console.info(`Semeando ${LEADS} leads…`);
  const { org, run, lead } = await seed(owner, userId);
  await owner.query("ANALYZE");

  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const issuer = "https://load.example/auth/v1";
  const jwk = { ...(await exportJWK(publicKey)), kid: "load", alg: "ES256", use: "sig" };
  const verifyToken = createJwtVerifier({ issuer, audience: "authenticated", getKey: createLocalJWKSet({ keys: [jwk] }) });
  const token = await new SignJWT({ role: "authenticated" })
    .setProtectedHeader({ alg: "ES256", kid: "load" })
    .setSubject(userId)
    .setIssuer(issuer)
    .setAudience("authenticated")
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(privateKey);
  const prisma = createPrismaClient(appUrl as string);
  // Só leituras: o aceite de convite (único uso do estado da conta) não é exercitado aqui.
  const accountStatus = () => Promise.resolve({ email: null, emailConfirmed: false });
  const app = createApp({ verifyToken, prisma, suppressionKey: "load-suppression-key-0123456789abcdef", accountStatus });
  const server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/workspaces/${org}`;

  const routes: [string, string][] = [
    ["Leads (25)", "/leads?limit=25"],
    ["Leads (100)", "/leads?limit=100"],
    ["Leads filtro etapa", "/leads?limit=25&stage=CONTACTED"],
    ["Detalhe do lead", `/leads/${lead}`],
    ["Score atual do lead", `/leads/${lead}/scores`],
    ["Fila de revisão", "/evidences?limit=25"],
    ["Resumo da revisão", "/evidences/summary"],
    ["Itens do radar", `/radar-runs/${run}/items?limit=25`],
    ["Pipeline", "/pipeline"],
    ["Piloto (métricas)", "/pilot"],
  ];
  const rows: string[] = [];
  let failed = false;
  for (const [label, path] of routes) {
    const result = await autocannon({
      url: `${base}${path}`,
      connections: CONNECTIONS,
      duration: DURATION,
      headers: { authorization: `Bearer ${token}` },
    });
    const p975 = result.latency.p97_5;
    const ok = result.non2xx === 0 && result.errors === 0 && p975 < TARGET_MS;
    if (!ok) failed = true;
    rows.push(
      `| ${label} | ${result.requests.average.toFixed(0)} | ${result.latency.p50} | ${result.latency.p90} | ${p975} | ${result.non2xx + result.errors} | ${ok ? "ok" : "ACIMA/ERRO"} |`,
    );
    console.info(`${label}: p50 ${result.latency.p50} ms · p97,5 ${p975} ms`);
  }
  console.info(`\n${LEADS} leads · ${CONNECTIONS} conexões · ${DURATION}s por rota · Node ${process.version} · ${process.platform}`);
  console.info("| Rota | req/s | p50 (ms) | p90 (ms) | p97,5 (ms) | erros | meta < 500 ms |");
  console.info("|---|---|---|---|---|---|---|");
  for (const r of rows) console.info(r);

  // Espera as requisições ainda em andamento terminarem antes de limpar o banco.
  await new Promise((r) => setTimeout(r, 5000));
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await prisma.$disconnect();
  if (KEEP) console.info(`Dados mantidos (LOAD_KEEP=1): organização ${org}, usuário ${userId}`);
  else await resetTestDatabase(ownerUrl as string);
  await owner.end();
  if (failed && LEADS <= 300) process.exitCode = 1;
}

void main();

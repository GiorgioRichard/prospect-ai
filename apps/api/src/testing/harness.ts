/**
 * Infra de teste da API: chaves JWT geradas no próprio teste (nenhum segredo real)
 * e banco descartável prospect_ai_test acessado pela role app_user.
 */
import { createPrismaClient, type PrismaClient } from "@prospect-ai/db";
import { loadTestDatabaseEnv, resetTestDatabase } from "@prospect-ai/db/testing";
import type { Express } from "express";
import { createLocalJWKSet, decodeJwt, exportJWK, generateKeyPair, SignJWT, type CryptoKey } from "jose";
import type { AccountStatusLookup } from "../account-status.js";
import { createApp } from "../app.js";
import type { RateLimits } from "../rate-limit.js";
import { createJwtVerifier } from "../auth.js";

export const TEST_ISSUER = "https://test-project.supabase.example/auth/v1";
export const TEST_AUDIENCE = "authenticated";
/** Chave só de teste (não é segredo). */
export const TEST_SUPPRESSION_KEY = "test-suppression-key-0123456789abcdef";
const KID = "test-key";

export interface TokenOptions {
  readonly issuer?: string;
  readonly audience?: string;
  readonly expiresIn?: string | number;
  readonly key?: CryptoKey;
  /** Claim `email` (padrão: nenhum). */
  readonly email?: string;
  /** Claim `aal` (padrão aal2, para as suítes de escrita de OWNER/ADMIN; testes do E19 passam aal1). */
  readonly aal?: "aal1" | "aal2" | null;
  /** Estado no "Supabase" de teste: e-mail confirmado (padrão true). */
  readonly emailConfirmed?: boolean;
}

export interface TestHarness {
  readonly app: Express;
  readonly prisma: PrismaClient;
  token(sub: string, options?: TokenOptions): Promise<string>;
  /** Par de chaves alheio ao JWKS confiável, com o mesmo kid. */
  readonly attackerKey: CryptoKey;
  close(): Promise<void>;
}

/** Limites folgados nos testes de integração; o teste de rate limit passa os próprios. */
const TEST_RATE_LIMITS: RateLimits = {
  public: { max: 10_000, windowMs: 60_000 },
  read: { max: 100_000, windowMs: 60_000 },
  write: { max: 100_000, windowMs: 60_000 },
};

export async function createTestHarness(options: { rateLimits?: RateLimits } = {}): Promise<TestHarness> {
  const env = loadTestDatabaseEnv();
  await resetTestDatabase(env.ownerUrl);

  const trusted = await generateKeyPair("ES256");
  const attacker = await generateKeyPair("ES256");
  const jwk = { ...(await exportJWK(trusted.publicKey)), kid: KID, alg: "ES256", use: "sig" };
  const verifyToken = createJwtVerifier({
    issuer: TEST_ISSUER,
    audience: TEST_AUDIENCE,
    getKey: createLocalJWKSet({ keys: [jwk] }),
  });

  // Supabase /auth/v1/user de mentira: lê o estado de conta que o próprio teste pôs no token.
  const accountStatus: AccountStatusLookup = (accessToken) => {
    const claims = decodeJwt(accessToken);
    return Promise.resolve({
      email: typeof claims["email"] === "string" ? claims["email"].toLowerCase() : null,
      emailConfirmed: claims["test_email_confirmed"] !== false,
    });
  };

  const prisma = createPrismaClient(env.appUrl);
  const app = createApp({
    verifyToken,
    prisma,
    suppressionKey: TEST_SUPPRESSION_KEY,
    accountStatus,
    rateLimits: options.rateLimits ?? TEST_RATE_LIMITS,
  });

  return {
    app,
    prisma,
    attackerKey: attacker.privateKey,
    token: (sub, options = {}) =>
      new SignJWT({
        role: "authenticated",
        ...(options.aal === null ? {} : { aal: options.aal ?? "aal2" }),
        ...(options.email ? { email: options.email } : {}),
        ...(options.emailConfirmed === false ? { test_email_confirmed: false } : {}),
      })
        .setProtectedHeader({ alg: "ES256", kid: KID })
        .setSubject(sub)
        .setIssuer(options.issuer ?? TEST_ISSUER)
        .setAudience(options.audience ?? TEST_AUDIENCE)
        .setIssuedAt()
        .setExpirationTime(options.expiresIn ?? "5m")
        .sign(options.key ?? trusted.privateKey),
    close: () => prisma.$disconnect(),
  };
}

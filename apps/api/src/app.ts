import { randomUUID } from "node:crypto";
import express, {
  type ErrorRequestHandler,
  type Express,
  type RequestHandler,
  type Response,
} from "express";
import type { ApiError, HealthResponse } from "@prospect-ai/contracts";
import type { PrismaClient } from "@prospect-ai/db";
import { requireAuth, type TokenVerifier } from "./auth.js";
import { DEFAULT_RATE_LIMITS, byPath, byUser, createRateLimiter, type RateLimits } from "./rate-limit.js";
import { HttpError } from "./http-error.js";
import { createAppearanceRouter } from "./appearance.js";
import { createAuditsRouter } from "./audits.js";
import { createDiagnosticsRouter, createPublicReportsRouter } from "./diagnostics.js";
import { createDuplicatesRouter } from "./duplicates.js";
import { createEvidencesRouter } from "./evidences.js";
import { createImportsRouter } from "./imports.js";
import { createJobsRouter } from "./jobs.js";
import { createLeadsRouter } from "./leads.js";
import { createMunicipalitiesRouter } from "./municipalities.js";
import { createPilotRouter } from "./pilot.js";
import { createPipelineRouter } from "./pipeline.js";
import { createActivityRouter } from "./activity.js";
import { createMessagesRouter } from "./messages.js";
import { createProfilesRouter } from "./profiles.js";
import { createSuppressionRouter } from "./suppression.js";
import { createRadarRouter } from "./radar.js";
import { createWorkspacesRouter } from "./workspaces.js";
import type { AccountStatusLookup } from "./account-status.js";
import {
  createAcceptInvitationRouter,
  createInvitationsRouter,
  createPublicInvitationsRouter,
} from "./invitations.js";
import { requireMfaForAdmins } from "./mfa.js";

export interface AppDependencies {
  readonly verifyToken: TokenVerifier;
  readonly prisma: PrismaClient;
  /** Chave do HMAC de supressão (ADR-009). */
  readonly suppressionKey: string;
  /** Estado da conta no Supabase (e-mail confirmado) para o aceite de convites (ADR-014). */
  readonly accountStatus: AccountStatusLookup;
  /** Limites de requisição (padrão em rate-limit.ts; os testes reduzem). */
  readonly rateLimits?: RateLimits;
}

export function createApp(deps: AppDependencies): Express {
  const app = express();
  app.disable("x-powered-by");
  const limits = deps.rateLimits ?? DEFAULT_RATE_LIMITS;

  app.use(assignRequestId);
  app.use(securityHeaders);
  app.use(express.json({ limit: "100kb" }));

  app.get("/health", (_req, res) => {
    const body: HealthResponse = { status: "ok" };
    res.json(body);
  });

  // Rotas públicas separadas (API.md): sem autenticação, sem contexto de workspace.
  app.use(
    "/public",
    createRateLimiter(limits.public, byPath),
    createPublicReportsRouter(deps.prisma),
    createPublicInvitationsRouter(deps.prisma),
  );

  // Autenticação e, em seguida, limites por usuário (contadores compartilhados por todas as rotas).
  const auth = [
    requireAuth(deps.verifyToken),
    createRateLimiter(limits.read, byUser("read")),
    createRateLimiter(limits.write, byUser("write")),
  ];
  // ADR-014: escrita de OWNER/ADMIN no workspace exige sessão AAL2.
  const workspaceAuth = [...auth, requireMfaForAdmins(deps.prisma)];
  app.use("/v1/municipalities", auth, createMunicipalitiesRouter(deps.prisma));
  app.use("/v1/invitations", auth, createAcceptInvitationRouter(deps.prisma, deps.accountStatus));
  app.use("/v1/workspaces/:workspaceId/profiles", workspaceAuth, createProfilesRouter(deps.prisma));
  app.use(
    "/v1/workspaces/:workspaceId",
    workspaceAuth,
    createInvitationsRouter(deps.prisma),
    createJobsRouter(deps.prisma),
    createImportsRouter(deps.prisma),
    createLeadsRouter(deps.prisma),
    createDuplicatesRouter(deps.prisma),
    createAuditsRouter(deps.prisma),
    createEvidencesRouter(deps.prisma),
    createRadarRouter(deps.prisma, deps.suppressionKey),
    createPipelineRouter(deps.prisma),
    createSuppressionRouter(deps.prisma, deps.suppressionKey),
    createMessagesRouter(deps.prisma, deps.suppressionKey),
    createDiagnosticsRouter(deps.prisma, deps.suppressionKey),
    createPilotRouter(deps.prisma),
    createAppearanceRouter(deps.prisma),
    createActivityRouter(deps.prisma),
  );
  app.use("/v1/workspaces", auth, createWorkspacesRouter(deps.prisma));

  app.use((_req, _res, next) => {
    next(new HttpError("NOT_FOUND", "Rota não encontrada"));
  });
  app.use(handleError);

  return app;
}

/**
 * Cabeçalhos de segurança da API (JSON): nada é renderizado como página nem embutido, e respostas
 * autenticadas não ficam em cache. A rota pública do PDF define o próprio cache e referrer.
 */
const securityHeaders: RequestHandler = (req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Cross-Origin-Resource-Policy", "same-site");
  res.setHeader("Referrer-Policy", "no-referrer");
  if (req.path.startsWith("/v1/")) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  }
  next();
};

/** Sempre gera um ID novo: não confiamos em cabeçalhos de request ID vindos do cliente. */
const assignRequestId: RequestHandler = (_req, res, next) => {
  const requestId = randomUUID();
  res.locals["requestId"] = requestId;
  res.setHeader("X-Request-Id", requestId);
  next();
};

function getRequestId(res: Response): string {
  const value: unknown = res.locals["requestId"];
  return typeof value === "string" ? value : randomUUID();
}

const handleError: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
  const requestId = getRequestId(res);
  const httpError = toHttpError(err);

  if (httpError.code === "INTERNAL") {
    // Registra apenas tipo e requestId; payloads e tokens podem conter dados sensíveis.
    console.error(`[api] erro interno requestId=${requestId}`, err instanceof Error ? err.name : typeof err);
  }

  const body: ApiError = {
    code: httpError.code,
    message: httpError.message,
    requestId,
    ...(httpError.details === undefined ? {} : { details: httpError.details }),
  };
  res.status(httpError.status).json(body);
};

function toHttpError(err: unknown): HttpError {
  if (err instanceof HttpError) return err;
  if (isBodyParserError(err, "entity.parse.failed")) {
    return new HttpError("INVALID_INPUT", "JSON inválido");
  }
  if (isBodyParserError(err, "entity.too.large")) {
    return new HttpError("INVALID_INPUT", "Corpo da requisição excede o limite");
  }
  return new HttpError("INTERNAL", "Erro interno");
}

function isBodyParserError(err: unknown, type: string): boolean {
  return typeof err === "object" && err !== null && "type" in err && err.type === type;
}

import type { RequestHandler } from "express";
import { z } from "zod";
import { withUserContext, type PrismaClient } from "@prospect-ai/db";
import { requiresMfa } from "@prospect-ai/domain";
import { getAuthContext } from "./auth.js";
import { HttpError } from "./http-error.js";

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const workspaceIdSchema = z.uuid();

/**
 * ADR-014: OWNER/ADMIN só escrevem no workspace com sessão AAL2 (TOTP verificado).
 * Leituras seguem liberadas para a tela de bloqueio e a matrícula funcionarem.
 * Fora do workspace (inexistente/sem vínculo) não decide nada: a rota responde 404 como sempre.
 */
export function requireMfaForAdmins(prisma: PrismaClient): RequestHandler {
  return async (req, res, next) => {
    if (READ_METHODS.has(req.method)) return next();
    const { userId, aal } = getAuthContext(res);
    if (aal === "aal2") return next();

    const workspaceId = workspaceIdSchema.safeParse(req.params["workspaceId"]);
    if (!workspaceId.success) return next();

    const membership = await withUserContext(prisma, userId, (tx) =>
      tx.membership.findUnique({
        where: { organizationId_userId: { organizationId: workspaceId.data, userId } },
        select: { role: true },
      }),
    );
    if (membership && requiresMfa(membership.role)) {
      throw new HttpError(
        "FORBIDDEN",
        "Ative a verificação em duas etapas para alterar este workspace",
        { reason: "MFA_REQUIRED" },
      );
    }
    next();
  };
}

import { Router } from "express";
import { z } from "zod";
import {
  acceptInvitationBodySchema,
  createInvitationBodySchema,
  type AcceptedInvitation,
  type CreatedInvitation,
  type Invitation,
  type InvitationList,
  type InvitationPreview,
} from "@prospect-ai/contracts";
import { isUniqueViolation, withUserContext, type PrismaClient, type Role } from "@prospect-ai/db";
import {
  INVITATION_TTL_DAYS,
  canManageMembers,
  createShareToken,
  decideAddMember,
  hashShareToken,
  isShareTokenFormat,
} from "@prospect-ai/domain";
import type { AccountStatusLookup } from "./account-status.js";
import { getAuthContext, getUserId } from "./auth.js";
import { HttpError } from "./http-error.js";
import { requireActorRole } from "./tenant.js";
import { parseInput } from "./validation.js";

const workspaceParamsSchema = z.object({ workspaceId: z.uuid() });
const invitationParamsSchema = z.object({ workspaceId: z.uuid(), invitationId: z.uuid() });
const DAY_MS = 86_400_000;
const LIST_LIMIT = 100;

interface InvitationRow {
  id: string;
  email: string;
  role: Role;
  invitedBy: string;
  expiresAt: Date;
  createdAt: Date;
}

const INVITATION_SELECT = {
  id: true,
  email: true,
  role: true,
  invitedBy: true,
  expiresAt: true,
  createdAt: true,
} as const;

function toInvitation(row: InvitationRow, now = new Date()): Invitation {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    status: row.expiresAt > now ? "PENDING" : "EXPIRED",
    invitedBy: row.invitedBy,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

const forbidden = () => new HttpError("FORBIDDEN", "Papel insuficiente para esta operação");

/** Convites do workspace (OWNER/ADMIN): listar pendentes, criar e revogar. */
export function createInvitationsRouter(prisma: PrismaClient): Router {
  const router = Router({ mergeParams: true });

  router.get("/invitations", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const rows = await withUserContext(prisma, userId, async (tx) => {
      const actor = await requireActorRole(tx, workspaceId, userId);
      if (!canManageMembers(actor)) throw forbidden();
      return tx.invitation.findMany({
        where: { organizationId: workspaceId, acceptedAt: null, revokedAt: null },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: LIST_LIMIT,
        select: INVITATION_SELECT,
      });
    });
    const now = new Date();
    const body: InvitationList = { items: rows.map((row) => toInvitation(row, now)) };
    res.json(body);
  });

  router.post("/invitations", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const input = parseInput(createInvitationBodySchema, req.body);
    const { token, hash } = createShareToken();

    const created = await withUserContext(prisma, userId, async (tx) => {
      const actor = await requireActorRole(tx, workspaceId, userId);
      if (!decideAddMember(actor, input.role).allowed) throw forbidden();
      const now = new Date();
      // Convite vencido e não usado do mesmo e-mail libera a vaga do pendente único.
      await tx.invitation.updateMany({
        where: {
          organizationId: workspaceId,
          email: input.email,
          acceptedAt: null,
          revokedAt: null,
          expiresAt: { lte: now },
        },
        data: { revokedAt: now, revokedBy: userId },
      });
      try {
        return await tx.invitation.create({
          data: {
            organizationId: workspaceId,
            email: input.email,
            role: input.role,
            tokenHash: hash,
            invitedBy: userId,
            createdAt: now,
            expiresAt: new Date(now.getTime() + INVITATION_TTL_DAYS * DAY_MS),
          },
          select: INVITATION_SELECT,
        });
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new HttpError("CONFLICT", "Já existe um convite pendente para este e-mail");
        }
        throw err;
      }
    });

    const body: CreatedInvitation = { invitation: toInvitation(created), token };
    res.status(201).json(body);
  });

  router.delete("/invitations/:invitationId", async (req, res) => {
    const userId = getUserId(res);
    const params = parseInput(invitationParamsSchema, req.params);
    await withUserContext(prisma, userId, async (tx) => {
      const actor = await requireActorRole(tx, params.workspaceId, userId);
      if (!canManageMembers(actor)) throw forbidden();
      const invitation = await tx.invitation.findFirst({
        where: { id: params.invitationId, organizationId: params.workspaceId, acceptedAt: null, revokedAt: null },
        select: { role: true },
      });
      if (!invitation) throw new HttpError("NOT_FOUND", "Convite não encontrado");
      if (!decideAddMember(actor, invitation.role).allowed) throw forbidden();
      await tx.invitation.update({
        where: { id: params.invitationId },
        data: { revokedAt: new Date(), revokedBy: userId },
      });
    });
    res.status(204).end();
  });

  return router;
}

/** Prévia pública do convite (ADR-014): resposta neutra para token inválido, vencido ou usado. */
export function createPublicInvitationsRouter(prisma: PrismaClient): Router {
  const router = Router();
  router.get("/invitations/:token", async (req, res) => {
    const token = typeof req.params["token"] === "string" ? req.params["token"] : "";
    const rows = isShareTokenFormat(token)
      ? await prisma.$queryRaw<{ workspace_name: string; email: string; role: Role; expires_at: Date }[]>`
          SELECT workspace_name, email, role, expires_at FROM app.preview_invitation(${hashShareToken(token)})`
      : [];
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    const row = rows[0];
    if (!row) throw new HttpError("NOT_FOUND", "Convite inválido, expirado ou já usado");
    const body: InvitationPreview = {
      workspaceName: row.workspace_name,
      email: row.email,
      role: row.role,
      expiresAt: row.expires_at.toISOString(),
    };
    res.json(body);
  });
  return router;
}

type AcceptOutcome = "ACCEPTED" | "ALREADY_MEMBER" | "NOT_FOUND" | "EMAIL_MISMATCH";

/** Aceite pelo usuário logado com o mesmo e-mail, já confirmado no provedor de identidade. */
export function createAcceptInvitationRouter(prisma: PrismaClient, accountStatus: AccountStatusLookup): Router {
  const router = Router();
  router.post("/accept", async (req, res) => {
    const auth = getAuthContext(res);
    const { token } = parseInput(acceptInvitationBodySchema, req.body);

    const account = await accountStatus(auth.accessToken);
    if (!account.emailConfirmed || !account.email) {
      throw new HttpError("FORBIDDEN", "Confirme seu e-mail antes de aceitar o convite", {
        reason: "EMAIL_NOT_CONFIRMED",
      });
    }

    const rows = await withUserContext(prisma, auth.userId, (tx) =>
      tx.$queryRaw<{ outcome: AcceptOutcome; organization_id: string | null; role: Role | null }[]>`
        SELECT outcome, organization_id, role FROM app.accept_invitation(${hashShareToken(token)}, ${account.email})`,
    );
    const row = rows[0];
    if (row?.outcome === "EMAIL_MISMATCH") {
      throw new HttpError("FORBIDDEN", "Este convite foi enviado para outro e-mail", { reason: "EMAIL_MISMATCH" });
    }
    if (!row || row.outcome === "NOT_FOUND" || !row.organization_id || !row.role) {
      throw new HttpError("NOT_FOUND", "Convite inválido, expirado ou já usado");
    }
    const body: AcceptedInvitation = { workspaceId: row.organization_id, role: row.role, outcome: row.outcome };
    res.json(body);
  });
  return router;
}

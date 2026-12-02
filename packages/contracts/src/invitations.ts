import { z } from "zod";
import { roleSchema } from "./workspaces.js";

/** Token do convite: 32 bytes aleatórios em base64url (43 caracteres). Só o hash fica no banco. */
export const invitationTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export const invitationEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(254));

export const invitationStatusSchema = z.enum(["PENDING", "EXPIRED"]);
export type InvitationStatus = z.infer<typeof invitationStatusSchema>;

/** Convite pendente visto por OWNER/ADMIN (o token nunca volta depois da criação). */
export const invitationSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  role: roleSchema,
  status: invitationStatusSchema,
  invitedBy: z.uuid(),
  expiresAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
});
export type Invitation = z.infer<typeof invitationSchema>;

export const createInvitationBodySchema = z.strictObject({
  email: invitationEmailSchema,
  role: roleSchema,
});
export type CreateInvitationBody = z.infer<typeof createInvitationBodySchema>;

/** Resposta da criação: o token aparece só aqui; o web monta o link /convite/<token>. */
export const createdInvitationSchema = z.object({
  invitation: invitationSchema,
  token: invitationTokenSchema,
});
export type CreatedInvitation = z.infer<typeof createdInvitationSchema>;

export const invitationListSchema = z.object({ items: z.array(invitationSchema) });
export type InvitationList = z.infer<typeof invitationListSchema>;

/** Prévia pública (GET /public/invitations/:token). */
export const invitationPreviewSchema = z.object({
  workspaceName: z.string(),
  email: z.string(),
  role: roleSchema,
  expiresAt: z.iso.datetime(),
});
export type InvitationPreview = z.infer<typeof invitationPreviewSchema>;

export const acceptInvitationBodySchema = z.strictObject({ token: invitationTokenSchema });
export type AcceptInvitationBody = z.infer<typeof acceptInvitationBodySchema>;

export const acceptedInvitationSchema = z.object({
  workspaceId: z.uuid(),
  role: roleSchema,
  outcome: z.enum(["ACCEPTED", "ALREADY_MEMBER"]),
});
export type AcceptedInvitation = z.infer<typeof acceptedInvitationSchema>;

/**
 * Motivos em `details.reason` de respostas 403 ligadas a conta (ADR-014).
 * MFA_REQUIRED: OWNER/ADMIN sem sessão AAL2 tentando escrever no workspace.
 */
export const accountForbiddenReasonSchema = z.enum([
  "MFA_REQUIRED",
  "EMAIL_NOT_CONFIRMED",
  "EMAIL_MISMATCH",
]);
export type AccountForbiddenReason = z.infer<typeof accountForbiddenReasonSchema>;

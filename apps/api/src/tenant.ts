import type { Role, TenantTx } from "@prospect-ai/db";
import { HttpError } from "./http-error.js";

/** Papel do usuário no workspace. Fora do tenant (ou inexistente) => 404, sem revelar existência. */
export async function requireActorRole(tx: TenantTx, workspaceId: string, userId: string): Promise<Role> {
  const membership = await tx.membership.findUnique({
    where: { organizationId_userId: { organizationId: workspaceId, userId } },
    select: { role: true },
  });
  if (!membership) throw new HttpError("NOT_FOUND", "Workspace não encontrado");
  return membership.role;
}

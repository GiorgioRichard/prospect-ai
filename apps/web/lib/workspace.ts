import { workspaceSchema, type Workspace } from "@prospect-ai/contracts";
import { requiresMfa } from "@prospect-ai/domain";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import { requireSession, type AuthenticatedContext } from "./session";

const workspaceIdSchema = z.uuid();

/**
 * Carrega o workspace do usuário (uma vez por request).
 * Workspace de outro tenant ou inexistente => 404, igual à API.
 */
export const loadWorkspace = cache(
  async (workspaceId: string): Promise<AuthenticatedContext & { workspace: Workspace }> => {
    if (!workspaceIdSchema.safeParse(workspaceId).success) notFound();
    const ctx = await requireSession();
    const result = await ctx.api.get(`/v1/workspaces/${workspaceId}`, workspaceSchema);
    if (!result.ok) {
      if (result.status === 404) notFound();
      throw new Error(`Falha ao carregar workspace (requestId ${result.error.requestId})`);
    }
    // ADR-014: Proprietário/Admin só usam o workspace com 2FA confirmado nesta sessão.
    if (requiresMfa(result.data.role) && ctx.aal !== "aal2") {
      redirect(`/conta/2fa?obrigatorio=1&next=${encodeURIComponent(`/w/${workspaceId}`)}`);
    }
    return { ...ctx, workspace: result.data };
  },
);

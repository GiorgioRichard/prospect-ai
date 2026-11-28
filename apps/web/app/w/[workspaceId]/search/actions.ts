"use server";

import { JOB_LIMITS, jobSchema } from "@prospect-ai/contracts";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormStatus } from "@/components/ui";
import { loadProfile } from "@/lib/profiles";
import { requireSession } from "@/lib/session";

const inputSchema = z.object({
  workspaceId: z.uuid(),
  idempotencyKey: z.uuid(),
  profileId: z.uuid(),
  limit: z.coerce.number().int().min(1).max(JOB_LIMITS.maxResults),
});

/**
 * Inicia a busca para as cidades e nichos do perfil escolhido.
 * A chave de idempotência é gerada ao renderizar o formulário: reenviar o mesmo formulário
 * (duplo clique, recarregar) devolve o mesmo job em vez de criar outro.
 */
export async function startSearch(
  workspaceId: string,
  idempotencyKey: string,
  _prev: FormStatus,
  formData: FormData,
): Promise<FormStatus> {
  const input = inputSchema.safeParse({
    workspaceId,
    idempotencyKey,
    profileId: formData.get("profileId"),
    limit: formData.get("limit"),
  });
  if (!input.success) {
    return { status: "error", message: `Escolha um perfil e um limite entre 1 e ${JOB_LIMITS.maxResults}.` };
  }

  const { api } = await requireSession();
  const profile = await loadProfile(api, workspaceId, input.data.profileId);
  const result = await api.post(
    `/v1/workspaces/${workspaceId}/search-jobs`,
    jobSchema,
    {
      municipalityIds: profile.regions.map((r) => r.id),
      niches: profile.niches,
      limit: input.data.limit,
    },
    { "Idempotency-Key": input.data.idempotencyKey },
  );
  if (!result.ok) return { status: "error", message: result.error.message };

  redirect(`/w/${workspaceId}/jobs/${result.data.id}`);
}

export async function cancelJob(workspaceId: string, jobId: string, _prev: FormStatus): Promise<FormStatus> {
  if (!z.object({ workspaceId: z.uuid(), jobId: z.uuid() }).safeParse({ workspaceId, jobId }).success) {
    return { status: "error", message: "Job inválido." };
  }
  const { api } = await requireSession();
  const result = await api.post(`/v1/workspaces/${workspaceId}/jobs/${jobId}/cancel`, jobSchema, {});
  if (!result.ok) return { status: "error", message: result.error.message };
  return { status: "success", message: "Cancelamento solicitado." };
}

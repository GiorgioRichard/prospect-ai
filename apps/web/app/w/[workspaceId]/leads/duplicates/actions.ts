"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { FormStatus } from "@/components/ui";
import { requireSession } from "@/lib/session";

const idsSchema = z.object({ workspaceId: z.uuid(), candidateId: z.uuid() });
const keptSchema = z.object({ keptLeadId: z.uuid().nullable() });

export async function mergeDuplicate(workspaceId: string, candidateId: string, _prev: FormStatus): Promise<FormStatus> {
  if (!idsSchema.safeParse({ workspaceId, candidateId }).success) return { status: "error", message: "Pedido inválido." };
  const { api } = await requireSession();
  const result = await api.post(`/v1/workspaces/${workspaceId}/duplicates/${candidateId}/merge`, keptSchema, {});
  if (!result.ok) return { status: "error", message: result.error.message };
  revalidatePath(`/w/${workspaceId}/leads/duplicates`);
  return { status: "success", message: "Empresas juntadas." };
}

export async function dismissDuplicate(workspaceId: string, candidateId: string, _prev: FormStatus): Promise<FormStatus> {
  if (!idsSchema.safeParse({ workspaceId, candidateId }).success) return { status: "error", message: "Pedido inválido." };
  const { api } = await requireSession();
  const result = await api.post(`/v1/workspaces/${workspaceId}/duplicates/${candidateId}/dismiss`, z.null(), {});
  if (!result.ok) return { status: "error", message: result.error.message };
  revalidatePath(`/w/${workspaceId}/leads/duplicates`);
  return { status: "success", message: "Sugestão descartada." };
}

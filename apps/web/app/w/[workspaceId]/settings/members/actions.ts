"use server";

import {
  addMemberBodySchema,
  memberSchema,
  updateMemberBodySchema,
} from "@prospect-ai/contracts";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormStatus } from "@/components/ui";
import { requireSession } from "@/lib/session";

const idsSchema = z.object({ workspaceId: z.uuid(), userId: z.uuid().optional() });

function membersPath(workspaceId: string): string {
  return `/w/${workspaceId}/settings/members`;
}

export async function addMember(workspaceId: string, _prev: FormStatus, formData: FormData): Promise<FormStatus> {
  if (!idsSchema.safeParse({ workspaceId }).success) return { status: "error", message: "Workspace inválido." };
  const input = addMemberBodySchema.safeParse({
    userId: String(formData.get("userId") ?? "").trim().toLowerCase(),
    role: formData.get("role"),
  });
  if (!input.success) return { status: "error", message: "Informe um ID de usuário (UUID) e um papel válidos." };

  const { api } = await requireSession();
  const result = await api.post(`/v1/workspaces/${workspaceId}/members`, memberSchema, input.data);
  if (!result.ok) return { status: "error", message: result.error.message };

  revalidatePath(membersPath(workspaceId));
  return { status: "success", message: "Membro adicionado." };
}

export async function changeMemberRole(
  workspaceId: string,
  userId: string,
  _prev: FormStatus,
  formData: FormData,
): Promise<FormStatus> {
  if (!idsSchema.safeParse({ workspaceId, userId }).success) return { status: "error", message: "Membro inválido." };
  const input = updateMemberBodySchema.safeParse({ role: formData.get("role") });
  if (!input.success) return { status: "error", message: "Papel inválido." };

  const { api } = await requireSession();
  const result = await api.patch(`/v1/workspaces/${workspaceId}/members/${userId}`, memberSchema, input.data);
  if (!result.ok) return { status: "error", message: result.error.message };

  revalidatePath(membersPath(workspaceId));
  return { status: "success", message: "Papel atualizado." };
}

export async function removeMember(workspaceId: string, userId: string, _prev: FormStatus): Promise<FormStatus> {
  if (!idsSchema.safeParse({ workspaceId, userId }).success) return { status: "error", message: "Membro inválido." };

  const ctx = await requireSession();
  const result = await ctx.api.delete(`/v1/workspaces/${workspaceId}/members/${userId}`);
  if (!result.ok) return { status: "error", message: result.error.message };

  // Quem saiu do próprio workspace perde o acesso: volta para o início.
  if (userId === ctx.userId) redirect("/");
  revalidatePath(membersPath(workspaceId));
  return { status: "success", message: "Membro removido." };
}

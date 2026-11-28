"use server";

import { createWorkspaceBodySchema, workspaceSchema } from "@prospect-ai/contracts";
import { redirect } from "next/navigation";
import type { FormStatus } from "@/components/ui";
import { requireSession } from "@/lib/session";

export async function createWorkspace(_prev: FormStatus, formData: FormData): Promise<FormStatus> {
  const input = createWorkspaceBodySchema.safeParse({ name: formData.get("name") });
  if (!input.success) return { status: "error", message: "Informe um nome com 1 a 100 caracteres." };

  const { api } = await requireSession();
  const result = await api.post("/v1/workspaces", workspaceSchema, input.data);
  if (!result.ok) return { status: "error", message: result.error.message };

  redirect(`/w/${result.data.id}`);
}

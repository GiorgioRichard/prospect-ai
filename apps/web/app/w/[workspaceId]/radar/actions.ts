"use server";

import { radarRunSchema } from "@prospect-ai/contracts";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormStatus } from "@/components/ui";
import { requireSession } from "@/lib/session";

/** Gera (ou abre) o radar desta semana do perfil; a chave de idempotência vem do formulário. */
export async function generateRadar(workspaceId: string, profileId: string, key: string, _prev: FormStatus): Promise<FormStatus> {
  if (!z.object({ w: z.uuid(), p: z.uuid(), k: z.uuid() }).safeParse({ w: workspaceId, p: profileId, k: key }).success) {
    return { status: "error", message: "Pedido inválido." };
  }
  const { api } = await requireSession();
  const result = await api.post(`/v1/workspaces/${workspaceId}/radar-runs`, radarRunSchema, { profileId }, { "Idempotency-Key": key });
  if (!result.ok) return { status: "error", message: result.error.message };
  redirect(`/w/${workspaceId}/radar?profile=${profileId}&run=${result.data.id}`);
}

const feedbackSchema = z.object({ relevant: z.enum(["true", "false"]), note: z.string().trim().max(500) });

export async function sendRadarFeedback(workspaceId: string, itemId: string, _prev: FormStatus, formData: FormData): Promise<FormStatus> {
  const form = feedbackSchema.safeParse({ relevant: formData.get("relevant"), note: formData.get("note") ?? "" });
  if (!z.object({ w: z.uuid(), i: z.uuid() }).safeParse({ w: workspaceId, i: itemId }).success || !form.success) {
    return { status: "error", message: "Pedido inválido." };
  }
  const { api } = await requireSession();
  const result = await api.post(
    `/v1/workspaces/${workspaceId}/radar-items/${itemId}/feedback`,
    z.object({ relevant: z.number(), notRelevant: z.number() }),
    { relevant: form.data.relevant === "true", ...(form.data.note ? { note: form.data.note } : {}) },
  );
  if (!result.ok) return { status: "error", message: result.error.message };
  revalidatePath(`/w/${workspaceId}/radar`);
  return { status: "success", message: "Feedback registrado. Ele não muda os pesos do score." };
}

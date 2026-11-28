"use server";

import { CSV_LIMITS } from "@prospect-ai/providers";
import { jobSchema } from "@prospect-ai/contracts";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormStatus } from "@/components/ui";
import { requireSession } from "@/lib/session";

const idsSchema = z.object({ workspaceId: z.uuid(), idempotencyKey: z.uuid() });

/** Envia o CSV e a declaração de origem à API, que valida e enfileira a importação. */
export async function uploadCsv(
  workspaceId: string,
  idempotencyKey: string,
  _prev: FormStatus,
  formData: FormData,
): Promise<FormStatus> {
  if (!idsSchema.safeParse({ workspaceId, idempotencyKey }).success) return { status: "error", message: "Pedido inválido." };
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { status: "error", message: "Escolha um arquivo CSV." };
  if (file.size > CSV_LIMITS.maxBytes) return { status: "error", message: "O arquivo passa de 5 MB." };

  const form = new FormData();
  form.set("origin", String(formData.get("origin") ?? ""));
  form.set("authorized", formData.get("authorized") === "on" ? "true" : "false");
  form.set("file", file, file.name);

  const { api } = await requireSession();
  const result = await api.postForm(`/v1/workspaces/${workspaceId}/imports`, jobSchema, form, {
    "Idempotency-Key": idempotencyKey,
  });
  if (!result.ok) {
    const detail = result.error.code === "INVALID_INPUT" && result.error.message === "Entrada inválida"
      ? "Descreva a origem dos dados (mínimo 10 caracteres) e confirme a autorização."
      : result.error.message;
    return { status: "error", message: detail };
  }
  redirect(`/w/${workspaceId}/jobs/${result.data.id}`);
}

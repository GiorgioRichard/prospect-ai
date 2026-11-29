"use server";

import { appearanceSchema, updateAppearanceBodySchema } from "@prospect-ai/contracts";
import { APPEARANCE_FIELDS } from "@prospect-ai/domain";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { FormStatus } from "@/components/ui";
import { requireSession } from "@/lib/session";

const workspaceIdSchema = z.uuid();

/** Salva as cores do workspace; a API confere formato e contraste de novo (ADR-012). */
export async function saveAppearance(
  workspaceId: string,
  _prev: FormStatus,
  formData: FormData,
): Promise<FormStatus> {
  if (!workspaceIdSchema.safeParse(workspaceId).success)
    return { status: "error", message: "Workspace inválido." };
  const input = updateAppearanceBodySchema.safeParse(
    Object.fromEntries(APPEARANCE_FIELDS.map((f) => [f, String(formData.get(f) ?? "").trim()])),
  );
  if (!input.success)
    return { status: "error", message: "Use cores no formato #RRGGBB em todos os campos." };

  const { api } = await requireSession();
  const result = await api.put(
    `/v1/workspaces/${workspaceId}/appearance`,
    appearanceSchema,
    input.data,
  );
  if (!result.ok) return { status: "error", message: result.error.message };

  // As cores entram no layout do workspace inteiro.
  revalidatePath(`/w/${workspaceId}`, "layout");
  return {
    status: "success",
    message: "Aparência salva. As cores já valem para todo o workspace.",
  };
}

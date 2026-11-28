"use server";

import { leadEventSchema, leadSchema } from "@prospect-ai/contracts";
import { LOST_REASONS, PIPELINE_NOTE_MAX_LENGTH, PIPELINE_STAGES } from "@prospect-ai/domain";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { FormStatus } from "@/components/ui";
import { requireSession } from "@/lib/session";

const idsSchema = z.object({ w: z.uuid(), l: z.uuid(), v: z.number().int().min(0) });
const stageFormSchema = z.object({
  stage: z.enum(PIPELINE_STAGES),
  lostReason: z.union([z.enum(LOST_REASONS), z.literal("")]),
  note: z.string().trim().max(PIPELINE_NOTE_MAX_LENGTH),
});

/** Move o lead de etapa; a versão vem da página que a pessoa estava vendo. */
export async function moveLead(
  workspaceId: string,
  leadId: string,
  expectedVersion: number,
  _prev: FormStatus,
  formData: FormData,
): Promise<FormStatus> {
  const ids = idsSchema.safeParse({ w: workspaceId, l: leadId, v: expectedVersion });
  const form = stageFormSchema.safeParse({
    stage: formData.get("stage"),
    lostReason: formData.get("lostReason") ?? "",
    note: formData.get("note") ?? "",
  });
  if (!ids.success || !form.success) return { status: "error", message: "Escolha uma etapa válida." };
  if (form.data.stage === "LOST" && !form.data.lostReason) return { status: "error", message: "Informe o motivo da perda." };

  const { api } = await requireSession();
  const result = await api.patch(`/v1/workspaces/${workspaceId}/leads/${leadId}/stage`, leadSchema, {
    stage: form.data.stage,
    expectedVersion,
    ...(form.data.stage === "LOST" && form.data.lostReason ? { lostReason: form.data.lostReason } : {}),
    ...(form.data.note ? { note: form.data.note } : {}),
  });
  if (!result.ok) return { status: "error", message: result.error.message };
  revalidatePath(`/w/${workspaceId}/pipeline`);
  revalidatePath(`/w/${workspaceId}/leads/${leadId}`);
  return { status: "success", message: "Etapa atualizada." };
}

export async function addLeadNote(workspaceId: string, leadId: string, _prev: FormStatus, formData: FormData): Promise<FormStatus> {
  const text = z.string().trim().min(1).max(PIPELINE_NOTE_MAX_LENGTH).safeParse(formData.get("text"));
  if (!z.object({ w: z.uuid(), l: z.uuid() }).safeParse({ w: workspaceId, l: leadId }).success || !text.success) {
    return { status: "error", message: "Escreva a anotação (até 1000 caracteres)." };
  }
  const { api } = await requireSession();
  const result = await api.post(`/v1/workspaces/${workspaceId}/leads/${leadId}/notes`, leadEventSchema, { text: text.data });
  if (!result.ok) return { status: "error", message: result.error.message };
  revalidatePath(`/w/${workspaceId}/leads/${leadId}`);
  return { status: "success", message: "Anotação registrada." };
}

"use server";

import { evidenceWithReviewsSchema } from "@prospect-ai/contracts";
import { EVIDENCE_STATUSES, REVIEW_DECISIONS, REVIEW_NOTE_MAX_LENGTH } from "@prospect-ai/domain";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { FormStatus } from "@/components/ui";
import { requireSession } from "@/lib/session";

const idsSchema = z.object({ w: z.uuid(), e: z.uuid(), s: z.enum(EVIDENCE_STATUSES) });
const formSchema = z.object({
  decision: z.enum(REVIEW_DECISIONS),
  note: z.string().trim().max(REVIEW_NOTE_MAX_LENGTH),
});

/** Aprova ou rejeita uma evidência; o estado esperado vem da página que a pessoa estava vendo. */
export async function reviewEvidence(
  workspaceId: string,
  evidenceId: string,
  expectedStatus: string,
  _prev: FormStatus,
  formData: FormData,
): Promise<FormStatus> {
  const ids = idsSchema.safeParse({ w: workspaceId, e: evidenceId, s: expectedStatus });
  const form = formSchema.safeParse({ decision: formData.get("decision"), note: formData.get("note") ?? "" });
  if (!ids.success || !form.success) return { status: "error", message: "Pedido inválido." };
  if (form.data.decision === "REJECT" && form.data.note.length === 0) {
    return { status: "error", message: "Explique o motivo da rejeição." };
  }

  const { api } = await requireSession();
  const result = await api.post(`/v1/workspaces/${workspaceId}/evidences/${evidenceId}/reviews`, evidenceWithReviewsSchema, {
    decision: form.data.decision,
    expectedStatus: ids.data.s,
    ...(form.data.note ? { note: form.data.note } : {}),
  });
  if (!result.ok) return { status: "error", message: result.error.message };

  revalidatePath(`/w/${workspaceId}/evidences`);
  revalidatePath(`/w/${workspaceId}/leads/[leadId]`, "page");
  return { status: "success", message: form.data.decision === "APPROVE" ? "Evidência aprovada." : "Evidência rejeitada." };
}

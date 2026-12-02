"use server";

import { leadWorkTypesSchema } from "@prospect-ai/contracts";
import { SERVICE_CODES, WORK_TYPE_MAX } from "@prospect-ai/domain";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { FormStatus } from "@/components/ui";
import { requireSession } from "@/lib/session";

const idsSchema = z.object({ w: z.uuid(), l: z.uuid(), expected: z.array(z.enum(SERVICE_CODES)).max(20) });
const formSchema = z.object({
  workTypes: z.array(z.enum(SERVICE_CODES)),
  acceptSuggestion: z.boolean(),
});

/** Grava o conjunto de tipos de trabalho; `expected` é o que a pessoa via (409 se outra pessoa mudou). */
export async function saveWorkTypes(
  workspaceId: string,
  leadId: string,
  expected: readonly string[],
  _prev: FormStatus,
  formData: FormData,
): Promise<FormStatus> {
  const ids = idsSchema.safeParse({ w: workspaceId, l: leadId, expected });
  const form = formSchema.safeParse({
    workTypes: [...new Set(formData.getAll("workType"))],
    acceptSuggestion: formData.get("acceptSuggestion") === "true",
  });
  if (!ids.success || !form.success) return { status: "error", message: "Escolha tipos de trabalho válidos." };
  if (form.data.workTypes.length > WORK_TYPE_MAX) {
    return { status: "error", message: `Marque no máximo ${WORK_TYPE_MAX} tipos de trabalho.` };
  }
  const { api } = await requireSession();
  const result = await api.put(`/v1/workspaces/${workspaceId}/leads/${leadId}/work-types`, leadWorkTypesSchema, {
    workTypes: form.data.workTypes,
    expected: ids.data.expected,
    acceptSuggestion: form.data.acceptSuggestion,
  });
  if (!result.ok) return { status: "error", message: result.error.message };
  revalidatePath(`/w/${workspaceId}/leads/${leadId}`);
  revalidatePath(`/w/${workspaceId}/leads`);
  revalidatePath(`/w/${workspaceId}/pipeline`);
  return { status: "success", message: "Tipo de trabalho salvo." };
}

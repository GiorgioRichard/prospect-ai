"use server";

import { createShareResultSchema, diagnosticVersionSchema } from "@prospect-ai/contracts";
import { SHARE_MAX_DAYS } from "@prospect-ai/domain";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { FormStatus } from "@/components/ui";
import { getServerEnv } from "@/lib/env";
import { requireSession } from "@/lib/session";

const uuid = z.uuid();
const ids = (...values: string[]) => values.every((v) => uuid.safeParse(v).success);
const fail = (message: string): FormStatus => ({ status: "error", message });

/** Gera nova versão com as evidências marcadas; a chave de idempotência vem do formulário. */
export async function generateDiagnostic(
  workspaceId: string,
  leadId: string,
  key: string,
  _prev: FormStatus,
  formData: FormData,
): Promise<FormStatus> {
  const evidenceIds = formData.getAll("evidenceId").map(String);
  if (!ids(workspaceId, leadId, key) || !ids(...evidenceIds)) return fail("Pedido inválido.");
  if (evidenceIds.length === 0) return fail("Marque ao menos uma evidência.");
  const { api } = await requireSession();
  const result = await api.post(
    `/v1/workspaces/${workspaceId}/leads/${leadId}/diagnostics`,
    diagnosticVersionSchema,
    { evidenceIds },
    { "Idempotency-Key": key },
  );
  if (!result.ok) return fail(result.error.message);
  revalidatePath(`/w/${workspaceId}/leads/${leadId}`);
  return { status: "success", message: `Versão ${result.data.version} em preparação. O PDF aparece aqui em instantes.` };
}

export type ShareState = FormStatus & { url?: string };

/** Cria o link público. O endereço só é mostrado agora (o sistema guarda apenas o hash). */
export async function createShare(
  workspaceId: string,
  diagnosticId: string,
  versionId: string,
  leadId: string,
  _prev: ShareState,
  formData: FormData,
): Promise<ShareState> {
  const days = z.coerce.number().int().min(1).max(SHARE_MAX_DAYS).safeParse(formData.get("days"));
  if (!ids(workspaceId, diagnosticId, versionId, leadId) || !days.success) return fail("Escolha a validade.");
  const { api } = await requireSession();
  const expiresAt = new Date(Date.now() + days.data * 86_400_000).toISOString();
  const result = await api.post(`/v1/workspaces/${workspaceId}/diagnostics/${diagnosticId}/shares`, createShareResultSchema, {
    versionId,
    expiresAt,
  });
  if (!result.ok) return fail(result.error.message);
  revalidatePath(`/w/${workspaceId}/leads/${leadId}`);
  return {
    status: "success",
    message: "Link criado. Copie agora: por segurança ele não será mostrado de novo.",
    url: new URL(result.data.sharePath, getServerEnv().APP_URL).toString(),
  };
}

export async function revokeShare(workspaceId: string, shareId: string, leadId: string, _prev: FormStatus): Promise<FormStatus> {
  if (!ids(workspaceId, shareId, leadId)) return fail("Pedido inválido.");
  const { api } = await requireSession();
  const result = await api.delete(`/v1/workspaces/${workspaceId}/shares/${shareId}`);
  if (!result.ok) return fail(result.error.message);
  revalidatePath(`/w/${workspaceId}/leads/${leadId}`);
  revalidatePath(`/w/${workspaceId}/diagnostics`);
  return { status: "success", message: "Link revogado. Quem abrir agora verá “relatório indisponível”." };
}

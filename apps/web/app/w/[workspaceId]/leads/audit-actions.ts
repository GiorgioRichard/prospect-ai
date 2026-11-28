"use server";

import { jobSchema } from "@prospect-ai/contracts";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormStatus } from "@/components/ui";
import { requireSession } from "@/lib/session";

/** Audita o site de um lead; a chave de idempotência vem do formulário renderizado. */
export async function auditLead(workspaceId: string, leadId: string, key: string, _prev: FormStatus): Promise<FormStatus> {
  if (!z.object({ w: z.uuid(), l: z.uuid(), k: z.uuid() }).safeParse({ w: workspaceId, l: leadId, k: key }).success) {
    return { status: "error", message: "Pedido inválido." };
  }
  const { api } = await requireSession();
  const result = await api.post(`/v1/workspaces/${workspaceId}/leads/${leadId}/audits`, jobSchema, {}, { "Idempotency-Key": key });
  if (!result.ok) return { status: "error", message: result.error.message };
  redirect(`/w/${workspaceId}/jobs/${result.data.id}`);
}

/** Audita em lote os leads com site não auditados nos últimos 7 dias. */
export async function auditPendingLeads(workspaceId: string, key: string, _prev: FormStatus): Promise<FormStatus> {
  if (!z.object({ w: z.uuid(), k: z.uuid() }).safeParse({ w: workspaceId, k: key }).success) {
    return { status: "error", message: "Pedido inválido." };
  }
  const { api } = await requireSession();
  const result = await api.post(`/v1/workspaces/${workspaceId}/audits`, jobSchema, {}, { "Idempotency-Key": key });
  if (!result.ok) return { status: "error", message: result.error.message };
  redirect(`/w/${workspaceId}/jobs/${result.data.id}`);
}

"use server";

import { leadSchema, pageSchema } from "@prospect-ai/contracts";
import { STAGE_LABELS } from "@prospect-ai/domain";
import { z } from "zod";
import { requireSession } from "@/lib/session";

export interface LeadHit {
  readonly id: string;
  readonly name: string;
  readonly detail: string;
}

/** Busca rápida de leads pelo nome para a paleta de comandos (⌘K). RLS da API decide o acesso. */
export async function searchLeadsForCommand(workspaceId: string, query: string): Promise<LeadHit[]> {
  const parsed = z.object({ w: z.uuid(), q: z.string().trim().min(2).max(100) }).safeParse({ w: workspaceId, q: query });
  if (!parsed.success) return [];
  const { api } = await requireSession();
  const params = new URLSearchParams({ q: parsed.data.q, limit: "6" });
  const result = await api.get(`/v1/workspaces/${workspaceId}/leads?${params.toString()}`, pageSchema(leadSchema));
  if (!result.ok) return [];
  return result.data.items.map((lead) => ({
    id: lead.id,
    name: lead.name,
    detail: [STAGE_LABELS[lead.stage], lead.municipality ? `${lead.municipality.name}/${lead.municipality.uf}` : null]
      .filter(Boolean)
      .join(" · "),
  }));
}

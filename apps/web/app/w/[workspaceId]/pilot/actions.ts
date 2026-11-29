"use server";

import { pilotCostSchema, pilotGateSchema, pilotPlanSchema } from "@prospect-ai/contracts";
import { GATE_STATUSES, NICHE_CODES, PILOT_DECISIONS, PILOT_GATES } from "@prospect-ai/domain";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { FormStatus } from "@/components/ui";
import { requireSession } from "@/lib/session";

const uuid = z.uuid();
const ids = (...values: string[]) => values.every((v) => uuid.safeParse(v).success);
const fail = (message: string): FormStatus => ({ status: "error", message });
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const done = (workspaceId: string, message: string): FormStatus => {
  revalidatePath(`/w/${workspaceId}/pilot`);
  revalidatePath(`/w/${workspaceId}`);
  return { status: "success", message };
};

const planForm = z.object({
  name: z.string().trim().min(1).max(100),
  segments: z.array(z.enum(NICHE_CODES)).min(1).max(10),
  municipalityIds: z.array(z.coerce.number().int()).min(1).max(100),
  startDate: isoDate,
  endDate: isoDate,
  targetCompanies: z.coerce.number().int().min(1).max(100000),
  precisionTarget: z.coerce.number().min(1).max(100),
  sampleTarget: z.coerce.number().int().min(1).max(100000),
});

export async function createPilot(workspaceId: string, _prev: FormStatus, formData: FormData): Promise<FormStatus> {
  const form = planForm.safeParse({
    name: formData.get("name"),
    segments: formData.getAll("segments"),
    municipalityIds: formData.getAll("municipalityIds"),
    startDate: formData.get("startDate"),
    endDate: formData.get("endDate"),
    targetCompanies: formData.get("targetCompanies"),
    precisionTarget: formData.get("precisionTarget"),
    sampleTarget: formData.get("sampleTarget"),
  });
  if (!ids(workspaceId) || !form.success) return fail("Preencha nome, segmentos, cidades e período.");
  const { api } = await requireSession();
  const result = await api.post(`/v1/workspaces/${workspaceId}/pilot`, pilotPlanSchema, {
    ...form.data,
    precisionTarget: form.data.precisionTarget / 100,
  });
  if (!result.ok) return fail(result.error.message);
  return done(workspaceId, "Piloto criado.");
}

export async function addCost(workspaceId: string, planId: string, _prev: FormStatus, formData: FormData): Promise<FormStatus> {
  const form = z
    .object({
      description: z.string().trim().min(1).max(200),
      incurredOn: isoDate,
      hours: z.string().trim(),
      rate: z.string().trim(),
      amount: z.string().trim(),
    })
    .safeParse({
      description: formData.get("description"),
      incurredOn: formData.get("incurredOn"),
      hours: formData.get("hours") ?? "",
      rate: formData.get("rate") ?? "",
      amount: formData.get("amount") ?? "",
    });
  if (!ids(workspaceId, planId) || !form.success) return fail("Preencha descrição e data.");
  const num = (v: string) => Number(v.replace(/\./g, "").replace(",", "."));
  const f = form.data;
  const body =
    f.hours && f.rate
      ? { hours: num(f.hours), hourlyRateCents: Math.round(num(f.rate) * 100) }
      : f.amount
        ? { amountCents: Math.round(num(f.amount) * 100) }
        : null;
  if (!body || Object.values(body).some((v) => !Number.isFinite(v) || v < 0)) {
    return fail("Informe horas e valor/hora, ou o valor direto (em reais).");
  }
  const { api } = await requireSession();
  const result = await api.post(`/v1/workspaces/${workspaceId}/pilot/${planId}/costs`, pilotCostSchema, {
    description: f.description,
    incurredOn: f.incurredOn,
    ...body,
  });
  if (!result.ok) return fail(result.error.message);
  return done(workspaceId, "Custo lançado.");
}

export async function removeCost(workspaceId: string, planId: string, costId: string, _prev: FormStatus): Promise<FormStatus> {
  if (!ids(workspaceId, planId, costId)) return fail("Pedido inválido.");
  const { api } = await requireSession();
  const result = await api.delete(`/v1/workspaces/${workspaceId}/pilot/${planId}/costs/${costId}`);
  if (!result.ok) return fail(result.error.message);
  return done(workspaceId, "Custo removido.");
}

export async function checkGate(workspaceId: string, planId: string, gate: string, _prev: FormStatus, formData: FormData): Promise<FormStatus> {
  const form = z
    .object({ gate: z.enum(PILOT_GATES), status: z.enum(GATE_STATUSES), note: z.string().trim().min(1).max(1000) })
    .safeParse({ gate, status: formData.get("status"), note: formData.get("note") });
  if (!ids(workspaceId, planId) || !form.success) return fail("Escolha a situação e descreva a evidência.");
  const { api } = await requireSession();
  const result = await api.put(`/v1/workspaces/${workspaceId}/pilot/${planId}/gates/${form.data.gate}`, pilotGateSchema, {
    status: form.data.status,
    note: form.data.note,
  });
  if (!result.ok) return fail(result.error.message);
  return done(workspaceId, "Gate atualizado.");
}

export async function decidePilot(workspaceId: string, planId: string, _prev: FormStatus, formData: FormData): Promise<FormStatus> {
  const form = z
    .object({ decision: z.enum(PILOT_DECISIONS), justification: z.string().trim().min(10).max(2000), confirm: z.literal("on") })
    .safeParse({ decision: formData.get("decision"), justification: formData.get("justification"), confirm: formData.get("confirm") });
  if (!ids(workspaceId, planId) || !form.success) return fail("Escolha a decisão, justifique (mínimo 10 caracteres) e confirme.");
  const { api } = await requireSession();
  const result = await api.post(
    `/v1/workspaces/${workspaceId}/pilot/${planId}/decision`,
    z.object({ id: z.uuid(), decision: z.enum(PILOT_DECISIONS) }),
    { decision: form.data.decision, justification: form.data.justification },
  );
  if (!result.ok) return fail(result.error.message);
  return done(workspaceId, "Decisão registrada. O piloto foi encerrado e as métricas foram congeladas.");
}

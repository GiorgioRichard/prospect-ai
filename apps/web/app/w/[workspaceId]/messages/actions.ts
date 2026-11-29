"use server";

import {
  createSuppressionResultSchema,
  followUpSchema,
  leadContactStatusSchema,
  messageSchema,
  templateSchema,
} from "@prospect-ai/contracts";
import { MESSAGE_CHANNELS, SUPPRESSION_CHANNELS, SUPPRESSION_REASONS, TEMPLATE_LIMITS } from "@prospect-ai/domain";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormStatus } from "@/components/ui";
import { requireSession } from "@/lib/session";

const uuid = z.uuid();
const ids = (...values: string[]) => values.every((v) => uuid.safeParse(v).success);
const fail = (message: string): FormStatus => ({ status: "error", message });
const tzSchema = z.coerce.number().int().min(-840).max(840);
/** Data/hora local do navegador (tz = getTimezoneOffset em minutos) para ISO UTC. */
const toUtc = (local: string, tz: number) => new Date(Date.parse(`${local}Z`) + tz * 60_000).toISOString();

/** Prepara o rascunho e abre em Mensagens. */
export async function prepareMessage(workspaceId: string, leadId: string, _prev: FormStatus, formData: FormData): Promise<FormStatus> {
  const choice = z
    .string()
    .regex(/^[0-9a-f-]{36}:\d+$/)
    .safeParse(formData.get("template"));
  if (!ids(workspaceId, leadId) || !choice.success) return fail("Escolha um template.");
  const [templateId = "", version = "1"] = choice.data.split(":");
  const { api } = await requireSession();
  const result = await api.post(`/v1/workspaces/${workspaceId}/leads/${leadId}/messages`, messageSchema, {
    templateId,
    templateVersion: Number(version),
  });
  if (!result.ok) return fail(result.error.message);
  redirect(`/w/${workspaceId}/messages?draft=${result.data.id}`);
}

const confirmSchema = z.object({
  channel: z.enum(MESSAGE_CHANNELS),
  sentAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
  followUp: z.enum(["on"]).optional(),
  followUpDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  tz: tzSchema,
});

/** Confirma que a pessoa enviou; a chave de idempotência vem do formulário renderizado. */
export async function confirmMessage(
  workspaceId: string,
  messageId: string,
  key: string,
  _prev: FormStatus,
  formData: FormData,
): Promise<FormStatus> {
  const form = confirmSchema.safeParse({
    channel: formData.get("channel"),
    sentAt: formData.get("sentAt"),
    followUp: formData.get("followUp") ?? undefined,
    followUpDate: formData.get("followUpDate") || undefined,
    tz: formData.get("tz"),
  });
  if (!ids(workspaceId, messageId, key) || !form.success) return fail("Preencha a data de envio.");
  const { api } = await requireSession();
  const result = await api.post(
    `/v1/workspaces/${workspaceId}/messages/${messageId}/confirm`,
    messageSchema,
    {
      channel: form.data.channel,
      sentAt: toUtc(form.data.sentAt, form.data.tz),
      followUpAt: form.data.followUp && form.data.followUpDate ? toUtc(`${form.data.followUpDate}T09:00`, form.data.tz) : null,
    },
    { "Idempotency-Key": key },
  );
  if (!result.ok) return fail(result.error.message);
  revalidatePath(`/w/${workspaceId}/messages`);
  return { status: "success", message: "Envio registrado no histórico do lead." };
}

export async function discardMessage(workspaceId: string, messageId: string, _prev: FormStatus): Promise<FormStatus> {
  if (!ids(workspaceId, messageId)) return fail("Pedido inválido.");
  const { api } = await requireSession();
  const result = await api.post(`/v1/workspaces/${workspaceId}/messages/${messageId}/discard`, messageSchema, {});
  if (!result.ok) return fail(result.error.message);
  revalidatePath(`/w/${workspaceId}/messages`);
  return { status: "success", message: "Rascunho descartado." };
}

export async function closeFollowUp(workspaceId: string, followUpId: string, _prev: FormStatus, formData: FormData): Promise<FormStatus> {
  const status = z.enum(["DONE", "CANCELED"]).safeParse(formData.get("status"));
  if (!ids(workspaceId, followUpId) || !status.success) return fail("Pedido inválido.");
  const { api } = await requireSession();
  const result = await api.patch(`/v1/workspaces/${workspaceId}/follow-ups/${followUpId}`, followUpSchema, { status: status.data });
  if (!result.ok) return fail(result.error.message);
  revalidatePath(`/w/${workspaceId}/messages`);
  return { status: "success", message: status.data === "DONE" ? "Follow-up concluído." : "Follow-up cancelado." };
}

export async function scheduleFollowUp(workspaceId: string, leadId: string, _prev: FormStatus, formData: FormData): Promise<FormStatus> {
  const form = z
    .object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      note: z.string().trim().max(500),
      tz: tzSchema,
    })
    .safeParse({ date: formData.get("date"), note: formData.get("note") ?? "", tz: formData.get("tz") });
  if (!ids(workspaceId, leadId) || !form.success) return fail("Escolha a data.");
  const { api } = await requireSession();
  const result = await api.post(`/v1/workspaces/${workspaceId}/leads/${leadId}/follow-ups`, followUpSchema, {
    dueAt: toUtc(`${form.data.date}T09:00`, form.data.tz),
    ...(form.data.note ? { note: form.data.note } : {}),
  });
  if (!result.ok) return fail(result.error.message);
  revalidatePath(`/w/${workspaceId}/leads/${leadId}`);
  revalidatePath(`/w/${workspaceId}/messages`);
  return { status: "success", message: "Follow-up agendado." };
}

export async function optOutLead(workspaceId: string, leadId: string, _prev: FormStatus, formData: FormData): Promise<FormStatus> {
  const form = z
    .object({ reason: z.enum(SUPPRESSION_REASONS), confirm: z.literal("on") })
    .safeParse({ reason: formData.get("reason"), confirm: formData.get("confirm") });
  if (!ids(workspaceId, leadId) || !form.success) return fail("Escolha o motivo e confirme.");
  const { api } = await requireSession();
  const result = await api.post(`/v1/workspaces/${workspaceId}/leads/${leadId}/opt-out`, leadContactStatusSchema, {
    reason: form.data.reason,
  });
  if (!result.ok) return fail(result.error.message);
  revalidatePath(`/w/${workspaceId}/leads/${leadId}`);
  return { status: "success", message: "Opt-out registrado. Este lead não pode mais ser contatado." };
}

export async function addSuppression(workspaceId: string, _prev: FormStatus, formData: FormData): Promise<FormStatus> {
  const form = z
    .object({ channel: z.enum(SUPPRESSION_CHANNELS), contact: z.string().trim().min(3).max(254), reason: z.enum(SUPPRESSION_REASONS) })
    .safeParse({ channel: formData.get("channel"), contact: formData.get("contact"), reason: formData.get("reason") });
  if (!ids(workspaceId) || !form.success) return fail("Informe o contato.");
  const { api } = await requireSession();
  const result = await api.post(`/v1/workspaces/${workspaceId}/suppression`, createSuppressionResultSchema, form.data);
  if (!result.ok) return fail(result.error.message);
  revalidatePath(`/w/${workspaceId}/settings/suppression`);
  return { status: "success", message: result.data.created ? "Contato suprimido." : "Este contato já estava suprimido." };
}

const templateFields = (formData: FormData) => ({
  name: String(formData.get("name") ?? "").trim(),
  subject: String(formData.get("subject") ?? "").trim(),
  body: String(formData.get("body") ?? "").trim(),
});

export async function createTemplate(workspaceId: string, _prev: FormStatus, formData: FormData): Promise<FormStatus> {
  const channel = z.enum(MESSAGE_CHANNELS).safeParse(formData.get("channel"));
  const f = templateFields(formData);
  if (!ids(workspaceId) || !channel.success || !f.name || !f.body || f.body.length > TEMPLATE_LIMITS.body) {
    return fail("Preencha nome, canal e texto.");
  }
  const { api } = await requireSession();
  const result = await api.post(`/v1/workspaces/${workspaceId}/message-templates`, templateSchema, {
    name: f.name,
    channel: channel.data,
    body: f.body,
    ...(f.subject ? { subject: f.subject } : {}),
  });
  if (!result.ok) return fail(result.error.message);
  revalidatePath(`/w/${workspaceId}/messages/templates`);
  return { status: "success", message: "Template criado." };
}

export async function updateTemplate(
  workspaceId: string,
  templateId: string,
  expectedVersion: number,
  _prev: FormStatus,
  formData: FormData,
): Promise<FormStatus> {
  const f = templateFields(formData);
  const archived = formData.get("archive") === "on";
  if (!ids(workspaceId, templateId) || !f.name || !f.body) return fail("Preencha nome e texto.");
  const { api } = await requireSession();
  const result = await api.patch(`/v1/workspaces/${workspaceId}/message-templates/${templateId}`, templateSchema, {
    expectedVersion,
    name: f.name,
    body: f.body,
    subject: f.subject,
    ...(archived ? { archived: true } : {}),
  });
  if (!result.ok) return fail(result.error.message);
  revalidatePath(`/w/${workspaceId}/messages/templates`);
  return { status: "success", message: archived ? "Template arquivado." : `Salvo (versão ${result.data.version}).` };
}

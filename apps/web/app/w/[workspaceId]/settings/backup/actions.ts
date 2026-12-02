"use server";

import { backupPreviewSchema, jobSchema, type BackupPreview } from "@prospect-ai/contracts";
import { BACKUP_CONFLICT_MODES, BACKUP_LIMITS } from "@prospect-ai/domain";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormStatus } from "@/components/ui";
import { requireSession } from "@/lib/session";

const idsSchema = z.object({ workspaceId: z.uuid(), idempotencyKey: z.uuid() });

export type BackupFormState =
  | { readonly status: "idle" }
  | { readonly status: "error"; readonly message: string }
  | { readonly status: "preview"; readonly preview: BackupPreview; readonly fileName: string };

function readFile(formData: FormData): File | string {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return "Escolha o arquivo de backup (.json).";
  if (file.size > BACKUP_LIMITS.maxBytes) return "O arquivo passa de 10 MB.";
  return file;
}

function toForm(file: File, fields: Record<string, string> = {}): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  form.set("file", file, file.name);
  return form;
}

/** Envia o arquivo para a prévia: a API valida tudo e não grava nada. */
export async function previewBackup(workspaceId: string, _prev: BackupFormState, formData: FormData): Promise<BackupFormState> {
  if (!z.uuid().safeParse(workspaceId).success) return { status: "error", message: "Pedido inválido." };
  const file = readFile(formData);
  if (typeof file === "string") return { status: "error", message: file };
  const { api } = await requireSession();
  const result = await api.postForm(`/v1/workspaces/${workspaceId}/backup/preview`, backupPreviewSchema, toForm(file));
  if (!result.ok) return { status: "error", message: result.error.message };
  return { status: "preview", preview: result.data, fileName: file.name };
}

/** Confirma a restauração: a API enfileira o job e a tela de acompanhamento mostra o resultado. */
export async function restoreBackup(
  workspaceId: string,
  idempotencyKey: string,
  _prev: FormStatus,
  formData: FormData,
): Promise<FormStatus> {
  if (!idsSchema.safeParse({ workspaceId, idempotencyKey }).success) return { status: "error", message: "Pedido inválido." };
  const file = readFile(formData);
  if (typeof file === "string") return { status: "error", message: file };
  const mode = z.enum(BACKUP_CONFLICT_MODES).safeParse(formData.get("conflictMode"));
  if (!mode.success) return { status: "error", message: "Escolha o que fazer com o que já existe." };
  if (formData.get("confirm") !== "on") return { status: "error", message: "Marque a confirmação para restaurar." };

  const { api } = await requireSession();
  const result = await api.postForm(
    `/v1/workspaces/${workspaceId}/backup/restore`,
    jobSchema,
    toForm(file, { conflictMode: mode.data, confirm: "true" }),
    { "Idempotency-Key": idempotencyKey },
  );
  if (!result.ok) return { status: "error", message: result.error.message };
  redirect(`/w/${workspaceId}/jobs/${result.data.id}`);
}

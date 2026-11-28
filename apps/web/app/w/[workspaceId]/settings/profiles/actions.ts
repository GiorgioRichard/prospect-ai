"use server";

import {
  commercialProfileSchema,
  createProfileBodySchema,
  municipalityListSchema,
  municipalitySearchQuerySchema,
  updateProfileBodySchema,
  type Municipality,
} from "@prospect-ai/contracts";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormStatus } from "@/components/ui";
import { describeProfileIssues, readProfileForm } from "@/lib/profile-form";
import { requireSession } from "@/lib/session";

const idsSchema = z.object({ workspaceId: z.uuid(), profileId: z.uuid().optional() });
const listPath = (workspaceId: string) => `/w/${workspaceId}/settings/profiles`;

export async function createProfile(workspaceId: string, _prev: FormStatus, formData: FormData): Promise<FormStatus> {
  if (!idsSchema.safeParse({ workspaceId }).success) return { status: "error", message: "Workspace inválido." };
  const input = createProfileBodySchema.safeParse(readProfileForm(formData));
  if (!input.success) return { status: "error", message: describeProfileIssues(input.error.issues) };

  const { api } = await requireSession();
  const result = await api.post(`/v1/workspaces/${workspaceId}/profiles`, commercialProfileSchema, input.data);
  if (!result.ok) return { status: "error", message: result.error.message };

  revalidatePath(listPath(workspaceId));
  redirect(listPath(workspaceId));
}

export async function updateProfile(
  workspaceId: string,
  profileId: string,
  expectedVersion: number,
  _prev: FormStatus,
  formData: FormData,
): Promise<FormStatus> {
  if (!idsSchema.safeParse({ workspaceId, profileId }).success) return { status: "error", message: "Perfil inválido." };
  const input = updateProfileBodySchema.safeParse({ expectedVersion, ...readProfileForm(formData) });
  if (!input.success) return { status: "error", message: describeProfileIssues(input.error.issues) };

  const { api } = await requireSession();
  const result = await api.patch(
    `/v1/workspaces/${workspaceId}/profiles/${profileId}`,
    commercialProfileSchema,
    input.data,
  );
  if (!result.ok) return { status: "error", message: result.error.message };

  revalidatePath(listPath(workspaceId));
  redirect(listPath(workspaceId));
}

export async function deleteProfile(workspaceId: string, profileId: string, _prev: FormStatus): Promise<FormStatus> {
  if (!idsSchema.safeParse({ workspaceId, profileId }).success) return { status: "error", message: "Perfil inválido." };

  const { api } = await requireSession();
  const result = await api.delete(`/v1/workspaces/${workspaceId}/profiles/${profileId}`);
  if (!result.ok) return { status: "error", message: result.error.message };

  revalidatePath(listPath(workspaceId));
  redirect(listPath(workspaceId));
}

/** Autocompletar de cidades; usado pelo campo de cidades no navegador via Server Action. */
export async function searchMunicipalities(query: string): Promise<Municipality[]> {
  const parsed = municipalitySearchQuerySchema.safeParse({ query, limit: 10 });
  if (!parsed.success) return [];

  const { api } = await requireSession();
  const params = new URLSearchParams({ query: parsed.data.query, limit: String(parsed.data.limit) });
  const result = await api.get(`/v1/municipalities?${params.toString()}`, municipalityListSchema);
  return result.ok ? result.data.items : [];
}

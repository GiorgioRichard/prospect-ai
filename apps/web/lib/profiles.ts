import { commercialProfileSchema, pageSchema, type CommercialProfile } from "@prospect-ai/contracts";
import { notFound } from "next/navigation";
import { z } from "zod";
import type { ApiClient } from "./api-client";

export async function listProfiles(api: ApiClient, workspaceId: string) {
  return api.get(`/v1/workspaces/${workspaceId}/profiles?limit=100`, pageSchema(commercialProfileSchema));
}

export async function loadProfile(api: ApiClient, workspaceId: string, profileId: string): Promise<CommercialProfile> {
  if (!z.uuid().safeParse(profileId).success) notFound();
  const result = await api.get(`/v1/workspaces/${workspaceId}/profiles/${profileId}`, commercialProfileSchema);
  if (!result.ok) {
    if (result.status === 404) notFound();
    throw new Error(`Falha ao carregar perfil (requestId ${result.error.requestId})`);
  }
  return result.data;
}

import { invitationPreviewSchema, invitationTokenSchema, type InvitationPreview } from "@prospect-ai/contracts";
import { getServerEnv } from "./env";

export function isInvitationToken(token: string): boolean {
  return invitationTokenSchema.safeParse(token).success;
}

/**
 * Prévia pública do convite (sem sessão). null = inválido, vencido, revogado ou já usado
 * — a API dá a mesma resposta para todos os casos.
 */
export async function loadInvitationPreview(token: string): Promise<InvitationPreview | null> {
  if (!isInvitationToken(token)) return null;
  try {
    const res = await fetch(new URL(`/public/invitations/${token}`, getServerEnv().API_URL), {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const parsed = invitationPreviewSchema.safeParse(await res.json().catch(() => null));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function invitationPath(token: string): string {
  return `/convite/${token}`;
}

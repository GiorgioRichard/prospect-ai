import type { createSupabaseServerClient } from "./supabase/server";
import { mfaErrorMessage, type AuthErrorLike } from "./auth-errors";

type SupabaseServerClient = Awaited<ReturnType<typeof createSupabaseServerClient>>;

export interface TotpFactorSummary {
  readonly id: string;
  readonly friendlyName: string | null;
  readonly createdAt: string;
}

/** Fatores TOTP verificados do usuário (consulta o Supabase: não confia no cookie). */
export async function listVerifiedTotp(supabase: SupabaseServerClient): Promise<TotpFactorSummary[] | null> {
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) return null;
  return data.totp
    .filter((f) => f.status === "verified")
    .map((f) => ({ id: f.id, friendlyName: f.friendly_name ?? null, createdAt: f.created_at }));
}

/**
 * Confere o código em cada app autenticador cadastrado (até 10, limite do Supabase) até um aceitar.
 * Sucesso eleva a sessão a AAL2 (cookies regravados pelo cliente do servidor).
 */
export async function verifyAnyTotp(
  supabase: SupabaseServerClient,
  factorIds: readonly string[],
  code: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  let lastError: AuthErrorLike = { code: "mfa_verification_failed" };
  for (const factorId of factorIds) {
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
    if (!error) return { ok: true };
    lastError = error;
    if (error.status === 429 || (error.status ?? 0) >= 500) break;
  }
  return { ok: false, message: mfaErrorMessage(lastError) };
}

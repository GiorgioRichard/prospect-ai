import { z } from "zod";
import { HttpError } from "./http-error.js";

export interface AccountStatus {
  readonly email: string | null;
  readonly emailConfirmed: boolean;
}

/**
 * Consulta o estado da conta no provedor de identidade com o token do próprio usuário.
 * O JWT não traz se o e-mail foi confirmado, e `user_metadata` é editável pelo usuário (ADR-014).
 */
export type AccountStatusLookup = (accessToken: string) => Promise<AccountStatus>;

const supabaseUserSchema = z.object({
  email: z.string().nullish(),
  email_confirmed_at: z.string().nullish(),
});

/** `GET {issuer}/user` do Supabase Auth (issuer = https://<ref>.supabase.co/auth/v1). */
export function createSupabaseAccountStatus(
  issuer: string,
  publishableKey: string,
  fetchImpl: typeof fetch = fetch,
): AccountStatusLookup {
  const url = `${issuer.replace(/\/$/, "")}/user`;
  return async (accessToken) => {
    let response: Response;
    try {
      response = await fetchImpl(url, {
        headers: { Authorization: `Bearer ${accessToken}`, apikey: publishableKey },
        signal: AbortSignal.timeout(5_000),
      });
    } catch {
      throw new HttpError("PROVIDER_UNAVAILABLE", "Provedor de autenticação indisponível");
    }
    if (response.status === 401 || response.status === 403) {
      throw new HttpError("UNAUTHENTICATED", "Token inválido ou expirado");
    }
    if (!response.ok) throw new HttpError("PROVIDER_UNAVAILABLE", "Provedor de autenticação indisponível");
    const parsed = supabaseUserSchema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new HttpError("PROVIDER_UNAVAILABLE", "Provedor de autenticação indisponível");
    return {
      email: parsed.data.email ? parsed.data.email.trim().toLowerCase() : null,
      emailConfirmed: Boolean(parsed.data.email_confirmed_at),
    };
  };
}

import { redirect } from "next/navigation";
import { createApiClient, type ApiClient } from "./api-client";
import { getServerEnv } from "./env";
import { createSupabaseServerClient } from "./supabase/server";

export interface AuthenticatedContext {
  readonly userId: string;
  readonly email: string | null;
  /** aal2 = código do app autenticador confirmado nesta sessão (ADR-014). */
  readonly aal: "aal1" | "aal2";
  readonly api: ApiClient;
}

/**
 * Verifica a sessão no servidor (assinatura do JWT via getClaims) e devolve o cliente da API.
 * Sem sessão válida, redireciona para /login.
 */
export async function requireSession(): Promise<AuthenticatedContext> {
  const supabase = await createSupabaseServerClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const claims = claimsData?.claims;
  if (!claims || typeof claims.sub !== "string") redirect("/login");

  // Usamos apenas o access_token da sessão (já validado acima); a API o valida de novo.
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) redirect("/login");

  return {
    userId: claims.sub,
    email: typeof claims.email === "string" ? claims.email : null,
    aal: claims.aal === "aal2" ? "aal2" : "aal1",
    api: createApiClient({ baseUrl: getServerEnv().API_URL, accessToken }),
  };
}

import { z } from "zod";

const configSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  /** Role app_user (sujeita a RLS). Nunca a URL do prospect_owner. */
  APP_DATABASE_URL: z.string().startsWith("postgresql://"),
  /** Ex.: https://<ref>.supabase.co/auth/v1 */
  SUPABASE_JWT_ISSUER: z.url(),
  /** Ex.: https://<ref>.supabase.co/auth/v1/.well-known/jwks.json */
  SUPABASE_JWKS_URL: z.url(),
  JWT_AUDIENCE: z.string().min(1).default("authenticated"),
  /** Chave publicável (pública) do Supabase: só para consultar /auth/v1/user com o token do usuário. */
  SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
  /** Chave do HMAC de supressão (ADR-009); nunca em logs ou respostas. */
  SUPPRESSION_HMAC_KEY: z.string().min(32),
});

export interface ApiConfig {
  readonly port: number;
  readonly databaseUrl: string;
  readonly jwtIssuer: string;
  readonly jwksUrl: string;
  readonly jwtAudience: string;
  readonly supabasePublishableKey: string;
  readonly suppressionKey: string;
}

export function loadConfig(env: NodeJS.ProcessEnv): ApiConfig {
  const parsed = configSchema.safeParse(env);
  if (!parsed.success) {
    // prettifyError lista apenas caminhos e mensagens, não valores.
    throw new Error(`Configuração inválida: ${z.prettifyError(parsed.error)}`);
  }
  const c = parsed.data;
  return {
    port: c.PORT,
    databaseUrl: c.APP_DATABASE_URL,
    jwtIssuer: c.SUPABASE_JWT_ISSUER,
    jwksUrl: c.SUPABASE_JWKS_URL,
    jwtAudience: c.JWT_AUDIENCE,
    supabasePublishableKey: c.SUPABASE_PUBLISHABLE_KEY,
    suppressionKey: c.SUPPRESSION_HMAC_KEY,
  };
}

import { z } from "zod";

/** Variáveis apenas de servidor. O navegador nunca fala com Supabase nem com a API diretamente. */
const serverEnvSchema = z.object({
  SUPABASE_URL: z.url(),
  SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
  API_URL: z.url().default("http://localhost:4000"),
  APP_URL: z.url().default("http://localhost:3000"),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cached: ServerEnv | undefined;

/** Lido sob demanda (não no import), para que o build não exija as variáveis. */
export function getServerEnv(): ServerEnv {
  if (cached) return cached;
  const parsed = serverEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(`Configuração inválida do web: ${z.prettifyError(parsed.error)}`);
  }
  cached = parsed.data;
  return cached;
}

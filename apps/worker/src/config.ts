import { z } from "zod";

const configSchema = z.object({
  /** Role app_user (sujeita a RLS). */
  APP_DATABASE_URL: z.string().startsWith("postgresql://"),
  OVERPASS_URL: z.url().default("https://overpass-api.de/api/interpreter"),
  OVERPASS_USER_AGENT: z
    .string()
    .min(5)
    .default("ProspectAI/0.4 (+https://github.com/GiorgioRichard/prospect-ai)"),
  WORKER_POLL_MS: z.coerce.number().int().min(250).max(60_000).default(2000),
  WORKER_LOCK_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
  WORKER_RETRY_BASE_SECONDS: z.coerce.number().int().min(1).max(3600).default(30),
});

export type WorkerConfig = z.infer<typeof configSchema>;

export function loadWorkerConfig(env: NodeJS.ProcessEnv): WorkerConfig {
  const parsed = configSchema.safeParse(env);
  if (!parsed.success) throw new Error(`Configuração inválida do worker: ${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

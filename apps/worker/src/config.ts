import { z } from "zod";

const configSchema = z.object({
  /** Role app_user (sujeita a RLS). */
  APP_DATABASE_URL: z.string().startsWith("postgresql://"),
  /** Chave do HMAC de supressão (ADR-009); a mesma da API. */
  SUPPRESSION_HMAC_KEY: z.string().min(32),
  OVERPASS_URL: z.url().default("https://overpass-api.de/api/interpreter"),
  OVERPASS_USER_AGENT: z
    .string()
    .min(5)
    .default("ProspectAI/0.4 (+https://github.com/GiorgioRichard/prospect-ai)"),
  AUDIT_USER_AGENT: z
    .string()
    .min(5)
    .default("ProspectAI-Audit/0.5 (+https://github.com/GiorgioRichard/prospect-ai)"),
  AUDIT_DELAY_MS: z.coerce.number().int().min(0).max(60_000).default(1000),
  EVIDENCE_EXPIRY_INTERVAL_MS: z.coerce.number().int().min(0).max(86_400_000).default(600_000),
  RADAR_SCHEDULE_INTERVAL_MS: z.coerce.number().int().min(0).max(86_400_000).default(900_000),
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

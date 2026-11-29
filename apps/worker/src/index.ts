import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { createPrismaClient } from "@prospect-ai/db";
import { createOverpassClient, safeFetch } from "@prospect-ai/providers";
import { loadWorkerConfig } from "./config.js";
import { startWorker } from "./worker.js";

const rootEnv = resolve(import.meta.dirname, "../../../.env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const config = loadWorkerConfig(process.env);
const prisma = createPrismaClient(config.APP_DATABASE_URL);
const provider = createOverpassClient({ endpoint: config.OVERPASS_URL, userAgent: config.OVERPASS_USER_AGENT });

const worker = startWorker({
  prisma,
  provider,
  pollMs: config.WORKER_POLL_MS,
  lockSeconds: config.WORKER_LOCK_SECONDS,
  retryBaseSeconds: config.WORKER_RETRY_BASE_SECONDS,
  suppressionKey: config.SUPPRESSION_HMAC_KEY,
  auditFetcher: (url) => safeFetch(url, { userAgent: config.AUDIT_USER_AGENT }),
  auditDelayMs: config.AUDIT_DELAY_MS,
  expiryIntervalMs: config.EVIDENCE_EXPIRY_INTERVAL_MS,
  radarScheduleIntervalMs: config.RADAR_SCHEDULE_INTERVAL_MS,
});

async function shutdown(signal: string): Promise<void> {
  console.info(`[worker] ${signal} recebido; terminando o job atual`);
  await worker.stop();
  await prisma.$disconnect();
  process.exit(0);
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

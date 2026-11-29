import { spawn } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { resetTestDatabase } from "@prospect-ai/db/testing";
import { E2E } from "./support/env";

/** Limpa o banco de testes e sobe o worker (processo sem porta HTTP, por isso fora do webServer). */
export default async function globalSetup() {
  if (existsSync(".env")) process.loadEnvFile(".env");
  await resetTestDatabase(E2E.ownerDatabaseUrl());

  // Comando fixo (sem entrada externa); no Windows o npm precisa de shell.
  const command = "npm exec -w @prospect-ai/worker -- tsx src/index.ts";
  const worker = spawn(process.platform === "win32" ? command : "npm", process.platform === "win32" ? [] : command.split(" ").slice(1), {
    shell: process.platform === "win32",
    detached: process.platform !== "win32",
    stdio: ["ignore", "inherit", "inherit"],
    env: {
      ...process.env,
      APP_DATABASE_URL: E2E.appDatabaseUrl(),
      OVERPASS_URL: E2E.overpassUrl,
      SUPPRESSION_HMAC_KEY: E2E.suppressionKey,
      WORKER_POLL_MS: "500",
      AUDIT_DELAY_MS: "0",
      RADAR_SCHEDULE_INTERVAL_MS: "0",
      EVIDENCE_EXPIRY_INTERVAL_MS: "0",
    },
  });
  if (worker.pid) writeFileSync("e2e/.worker.pid", String(worker.pid));
}

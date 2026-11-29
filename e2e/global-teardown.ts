import { execSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";

/** Encerra o worker iniciado no globalSetup (e seus filhos). */
export default function globalTeardown() {
  const file = "e2e/.worker.pid";
  if (!existsSync(file)) return;
  const pid = Number(readFileSync(file, "utf8"));
  rmSync(file);
  if (!Number.isInteger(pid) || pid <= 0) return;
  try {
    if (process.platform === "win32") execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" });
    else process.kill(-pid, "SIGTERM");
  } catch {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // já terminou
    }
  }
}

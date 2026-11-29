import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SUPPORT_GUIDE, SUPPORT_STEP_COUNT } from "./support-guide";

/** Todo o texto das telas, para conferir que os botões citados no guia existem. */
function sourceText(dir: string): string {
  return readdirSync(dir)
    .map((name) => join(dir, name))
    .map((path) => (statSync(path).isDirectory() ? sourceText(path) : path.endsWith(".tsx") ? readFileSync(path, "utf8") : ""))
    .join("\n");
}

// Rótulos montados em tempo de execução (canal da mensagem) e trechos de domínio.
const DYNAMIC = new Set(["Abrir no WhatsApp", "Abrir no E-mail"]);

describe("guia do Suporte", () => {
  const app = sourceText(join(__dirname, "..", "app"));
  const quoted = SUPPORT_GUIDE.flatMap((p) => p.steps.flatMap((s) => s.actions))
    .flatMap((a) => [...a.matchAll(/"([^"]+)"/g)].map((m) => m[1] ?? ""))
    .filter((label) => !DYNAMIC.has(label));

  it("tem 16 passos com ids únicos", () => {
    const ids = SUPPORT_GUIDE.flatMap((p) => p.steps.map((s) => s.id));
    expect(SUPPORT_STEP_COUNT).toBe(16);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(quoted)("o rótulo citado \"%s\" existe na interface", (label) => {
    expect(app).toContain(label);
  });

  it("atalhos apontam para telas que existem", () => {
    for (const step of SUPPORT_GUIDE.flatMap((p) => p.steps)) {
      if (!step.link) continue;
      const dir = join(__dirname, "..", "app", "w", "[workspaceId]", ...step.link.path.split("/").filter(Boolean));
      expect(statSync(join(dir, "page.tsx")).isFile(), step.link.path).toBe(true);
    }
  });
});

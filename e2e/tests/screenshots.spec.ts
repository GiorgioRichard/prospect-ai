/**
 * Capturas claro/escuro × desktop/375 px para o PR do E16 (docs/screenshots/e16).
 * Só roda com E2E_SCREENSHOTS=1; fora disso é ignorado.
 */
import { api, expect, seedEvidence, seedLead, settleAnimations, sql, test } from "../support/fixtures";

test.skip(!process.env["E2E_SCREENSHOTS"], "capturas só sob demanda (E2E_SCREENSHOTS=1)");

const SHOTS = [
  { path: "", name: "visao-geral" },
  { path: "/leads", name: "leads" },
  { path: "/pipeline", name: "pipeline" },
  { path: "/messages", name: "mensagens" },
  { path: "/radar", name: "radar" },
  { path: "/evidences", name: "evidencias" },
  { path: "/settings/appearance", name: "aparencia" },
];

for (const theme of ["light", "dark"] as const) {
  test(`capturas ${theme}`, async ({ page, workspace, context, user }, info) => {
    await context.addCookies([{ name: "pa-theme", value: theme, domain: "localhost", path: "/" }]);
    const leadId = await seedLead(workspace.id, {
      name: "Clínica Sorriso Paulista",
      email: "contato@sorriso.example",
    });
    await seedEvidence(workspace.id, leadId, "HTTPS_VALID", { valid: false });
    await seedLead(workspace.id, { name: "Odonto Vila Mariana" });
    // Movimento real para a Visão geral ter atividade (leads em semanas diferentes e etapas).
    const names = ["Sorriso Pinheiros", "Clínica Moema", "Odonto Paulista", "Dente Feliz Lapa", "Clínica Tatuapé", "Odonto Butantã"];
    for (const [i, name] of names.entries()) {
      const id = await seedLead(workspace.id, { name });
      await sql(`UPDATE "Lead" SET "createdAt" = now() - ($1 || ' days')::interval WHERE id = $2`, [String(i * 9), id]);
      const stages = i % 3 === 0 ? ["CONTACTED", "REPLIED", "INTERESTED"] : i % 3 === 1 ? ["CONTACTED"] : [];
      for (const [v, stage] of stages.entries()) {
        await api(user, "PATCH", `/v1/workspaces/${workspace.id}/leads/${id}/stage`, { stage, expectedVersion: v });
      }
    }
    const device = info.project.name;
    const shots = [...SHOTS, { path: `/leads/${leadId}`, name: "lead" }];
    for (const shot of shots) {
      await page.goto(`${workspace.base}${shot.path}`);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      // Capturar o estado final: animações de entrada terminadas e números já contados.
      await page.waitForLoadState("networkidle");
      await settleAnimations(page);
      await page.waitForTimeout(1200);
      await page.screenshot({
        path: `docs/screenshots/e16/${device}-${theme}-${shot.name}.png`,
      });
    }
    if (device === "mobile") {
      await page.getByRole("button", { name: "Abrir menu" }).click();
      await page.screenshot({ path: `docs/screenshots/e16/${device}-${theme}-menu.png` });
    }
  });
}

/**
 * Capturas claro/escuro × desktop/375 px para o PR do E16 (docs/screenshots/e16).
 * Só roda com E2E_SCREENSHOTS=1; fora disso é ignorado.
 */
import { expect, seedEvidence, seedLead, test } from "../support/fixtures";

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
  test(`capturas ${theme}`, async ({ page, workspace, context }, info) => {
    await context.addCookies([{ name: "pa-theme", value: theme, domain: "localhost", path: "/" }]);
    const leadId = await seedLead(workspace.id, {
      name: "Clínica Sorriso Paulista",
      email: "contato@sorriso.example",
    });
    await seedEvidence(workspace.id, leadId, "HTTPS_VALID", { valid: false });
    await seedLead(workspace.id, { name: "Odonto Vila Mariana" });
    const device = info.project.name;
    const shots = [...SHOTS, { path: `/leads/${leadId}`, name: "lead" }];
    for (const shot of shots) {
      await page.goto(`${workspace.base}${shot.path}`);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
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

import { expect, hasNoHorizontalScroll, seedEvidence, seedLead, test } from "../support/fixtures";

const PAGES = ["", "/pilot", "/radar", "/leads", "/pipeline", "/messages", "/diagnostics", "/evidences", "/settings/suppression"];

test("mobile (375 px): telas principais sem rolagem horizontal", async ({ page, workspace }) => {
  const leadId = await seedLead(workspace.id, { name: "Clínica Celular com um nome bem comprido para testar quebra de linha" });
  await seedEvidence(workspace.id, leadId, "HTTPS_VALID", { valid: false });
  const wide: string[] = [];
  for (const path of [...PAGES, `/leads/${leadId}`]) {
    await page.goto(`${workspace.base}${path}`);
    if (!(await hasNoHorizontalScroll(page))) wide.push(path || "/");
  }
  expect(wide).toEqual([]);
});

test("mobile: login cabe na tela", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("button", { name: "Enviar link de acesso" })).toBeVisible();
  expect(await hasNoHorizontalScroll(page)).toBe(true);
});

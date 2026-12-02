import { expect, hasNoHorizontalScroll, seedEvidence, seedLead, test } from "../support/fixtures";

const PAGES = ["", "/pilot", "/radar", "/leads", "/pipeline", "/messages", "/diagnostics", "/evidences", "/settings/suppression", "/settings/members", "/settings/appearance", "/settings/backup", "/messages/templates", "/search", "/support"];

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

test("mobile: menu em gaveta abre, navega, fecha com Esc e tem o sol/lua", async ({ page, workspace }) => {
  await page.goto(workspace.base);
  const open = page.getByRole("button", { name: "Abrir menu" });
  await expect(open).toBeVisible();
  // A barra lateral fixa não aparece em 375 px.
  await expect(page.getByRole("navigation", { name: "Principal" })).toBeHidden();
  const box = await open.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);

  await open.click();
  const drawer = page.getByRole("dialog", { name: "Menu principal" });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole("navigation", { name: "Principal" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(open).toBeFocused();

  await open.click();
  await drawer.getByRole("button", { name: "Tema escuro" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await drawer.getByRole("link", { name: "Leads" }).click();
  await expect(page).toHaveURL(/\/leads$/);
  await expect(drawer).toBeHidden();
  await expect(page.getByRole("heading", { name: "Leads", level: 1 })).toBeVisible();
  expect(await hasNoHorizontalScroll(page)).toBe(true);
});

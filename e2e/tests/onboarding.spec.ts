import { expect, signIn, test } from "../support/fixtures";

test("sem sessão, páginas internas levam ao login", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole("button", { name: /link/i })).toBeVisible();
});

test("onboarding: entrar, criar workspace e o primeiro perfil comercial", async ({ page, context }) => {
  await signIn(context);
  await page.goto("/");
  await expect(page).toHaveURL(/\/onboarding/);

  await page.getByLabel("Nome do workspace").fill("Agência E2E");
  await page.getByRole("button", { name: "Criar workspace" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Visão geral" })).toBeVisible();
  await expect(page.getByRole("main").getByText("Agência E2E", { exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Criar primeiro perfil" }).click();
  await page.getByLabel("Nome do perfil").fill("Sites para dentistas em SP");
  await page.getByLabel("Site institucional").check();
  await page.getByLabel("Odontologia").check();
  await page.getByRole("combobox").fill("São Paulo");
  await page.getByRole("option", { name: "São Paulo/SP" }).click();
  await page.getByRole("button", { name: "Criar perfil" }).click();

  await expect(page.getByText("Sites para dentistas em SP")).toBeVisible();
  await expect(page.getByText("São Paulo/SP")).toBeVisible();
});

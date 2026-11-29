import { expect, test } from "../support/fixtures";

test("suporte: menu abre o passo a passo e os atalhos levam às telas", async ({ page, workspace }) => {
  await page.goto(workspace.base);
  await page.getByRole("navigation", { name: "Conta" }).getByRole("link", { name: "Suporte" }).click();

  await expect(page).toHaveURL(`${workspace.base}/support`);
  await expect(page.getByRole("heading", { level: 1, name: "Do zero ao primeiro cliente" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 3 })).toHaveCount(16);

  // Índice de etapas leva à seção.
  await page.getByRole("navigation", { name: "Etapas do guia" }).getByRole("link", { name: /Abordar/ }).click();
  await expect(page).toHaveURL(/#abordar$/);

  // Perguntas frequentes abrem no lugar.
  await page.getByText("O sistema envia mensagens por mim?").click();
  await expect(page.getByText("Nada é disparado automaticamente.")).toBeVisible();

  await page.getByRole("link", { name: "Abrir Pipeline" }).click();
  await expect(page).toHaveURL(`${workspace.base}/pipeline`);
});

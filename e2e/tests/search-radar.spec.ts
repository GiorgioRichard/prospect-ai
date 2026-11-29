import { expect, test, waitForJobs } from "../support/fixtures";

test("busca OSM pelo worker e radar semanal com feedback", async ({ page, workspace, profileId }) => {
  expect(profileId).toBeTruthy();

  // Busca: o worker real consulta o Overpass falso e cria os leads do nicho pedido.
  await page.goto(`${workspace.base}/search`);
  await page.getByRole("button", { name: "Buscar empresas" }).click();
  await expect(page).toHaveURL(/\/jobs\//);
  await expect(page.getByRole("status").filter({ hasText: "Concluída" })).toBeVisible({ timeout: 60_000 });

  await page.goto(`${workspace.base}/leads`);
  await expect(page.getByRole("link", { name: "Clínica Sorriso Teste" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Odonto Centro Teste" })).toBeVisible();
  await expect(page.getByText("Advocacia Teste")).toHaveCount(0);

  // Radar: gerar, o worker calcula, e o snapshot aparece com fatores e feedback.
  await page.goto(`${workspace.base}/radar`);
  await page.getByRole("button", { name: "Gerar radar desta semana" }).click();
  await waitForJobs(workspace.id);
  await page.reload();
  await expect(page.getByText(/2 no radar de 2 leads do perfil/)).toBeVisible();
  const row = page.getByRole("row", { name: /Clínica Sorriso Teste/ });
  await row.getByText("Fatores e evidências").click();
  await expect(row.getByText(/Capacidade comercial: desconhecido/)).toBeVisible();
  await row.getByRole("button", { name: "Relevante", exact: true }).click();
  await expect(row.getByText(/Feedback registrado/)).toBeVisible();
});

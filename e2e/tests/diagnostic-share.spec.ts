import { expect, seedEvidence, seedLead, test, waitForJobs } from "../support/fixtures";

test("diagnóstico em PDF, link público sem login e revogação", async ({ page, browser, workspace }) => {
  const leadId = await seedLead(workspace.id, { name: "Clínica Diagnóstico" });
  await seedEvidence(workspace.id, leadId, "HTTPS_VALID", { valid: false }, "HUMAN_VERIFIED");

  await page.goto(`${workspace.base}/leads/${leadId}`);
  await page.getByRole("button", { name: "Gerar nova versão do diagnóstico" }).click();
  await expect(page.getByText(/Versão 1 em preparação/)).toBeVisible();
  await waitForJobs(workspace.id);
  await page.reload();

  // Download autenticado.
  const href = await page.getByRole("link", { name: "Baixar PDF" }).getAttribute("href");
  const download = await page.request.get(href ?? "");
  expect(download.headers()["content-type"]).toContain("application/pdf");
  expect((await download.body()).subarray(0, 5).toString()).toBe("%PDF-");

  // Link: mostrado uma vez; abre sem cookies, com cabeçalhos de privacidade.
  await page.getByRole("button", { name: "Criar link para enviar" }).click();
  const url = await page.getByLabel("Link do relatório").inputValue();
  expect(url).toMatch(/\/r\/[A-Za-z0-9_-]{43}$/);
  const anonymous = await browser.newContext();
  const open = await anonymous.request.get(url);
  expect(open.status()).toBe(200);
  expect(open.headers()["content-type"]).toContain("application/pdf");
  expect(open.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  expect(open.headers()["referrer-policy"]).toBe("no-referrer");

  // Revogar: o mesmo link passa a mostrar a página neutra.
  await page.reload();
  await page.getByRole("button", { name: "Revogar" }).click();
  await expect(page.getByText(/· revogado ·/)).toBeVisible();
  const anonPage = await anonymous.newPage();
  const res = await anonPage.goto(url);
  expect(res?.status()).toBe(404);
  await expect(anonPage.getByRole("heading", { name: "Relatório indisponível" })).toBeVisible();
  await anonymous.close();
});

import { expect, seedEvidence, seedLead, sql, test } from "../support/fixtures";

test("revisão de evidências: aprovar e rejeitar com nota", async ({ page, workspace }) => {
  const leadId = await seedLead(workspace.id, { name: "Clínica Revisão" });
  await seedEvidence(workspace.id, leadId, "HTTPS_VALID", { valid: false });
  await seedEvidence(workspace.id, leadId, "SEO_TITLE", { present: false });

  await page.goto(`${workspace.base}/evidences`);
  const https = page.getByRole("row", { name: /HTTPS com certificado válido/ });
  await https.getByRole("button", { name: "Aprovar" }).click();
  await expect(https).toHaveCount(0); // sai da fila de pendentes

  const title = page.getByRole("row", { name: /Título da página/ });
  await title.getByRole("button", { name: "Rejeitar" }).click();
  await expect(title.getByRole("alert")).toHaveText("Explique o motivo da rejeição.");
  await title.getByLabel(/Nota/).fill("O título existe; a auditoria leu a página errada");
  await title.getByRole("button", { name: "Rejeitar" }).click();
  await expect(title).toHaveCount(0);

  await page.reload();
  await expect(page.getByText("Nada pendente")).toBeVisible();
  await expect(page.getByText("50%")).toBeVisible(); // 1 aprovada, 1 rejeitada
});

test("pipeline pelo teclado: mover, perder com motivo e conflito de edição", async ({ page, workspace }) => {
  const leadId = await seedLead(workspace.id, { name: "Clínica Pipeline" });

  await page.goto(`${workspace.base}/pipeline`);
  const card = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: "Clínica Pipeline" }) });
  const select = card.getByRole("combobox", { name: /Mover para/ });
  await select.focus();
  await select.selectOption("LOST");
  await card.getByLabel("Motivo da perda").selectOption("NO_BUDGET");
  await card.getByLabel(/Nota/).fill("Pediu para falar em março");
  await card.getByLabel(/Nota/).press("Enter");
  const lost = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: /Perdido/ }) });
  await expect(lost.getByRole("link", { name: "Clínica Pipeline" })).toBeVisible();

  // Histórico com autor e data; depois, alguém muda o lead enquanto a página está aberta.
  await page.goto(`${workspace.base}/leads/${leadId}`);
  await expect(page.getByText(/Você moveu de Novo para Perdido \(Sem orçamento\)/)).toBeVisible();
  await sql(`UPDATE "Lead" SET version = version + 1 WHERE id = $1`, [leadId]);
  await page.getByLabel("Mover para", { exact: true }).selectOption("CONTACTED");
  await page.getByRole("button", { name: "Mover" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /alterado por outra pessoa/ })).toBeVisible();
});

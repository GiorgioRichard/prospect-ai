import { expect, seedEvidence, seedLead, test } from "../support/fixtures";

test("mensagem manual com campo opcional, confirmação, follow-up e opt-out bloqueando contato", async ({ page, workspace }) => {
  const leadId = await seedLead(workspace.id, { name: "Clínica Mensagem", email: "contato@clinica.example" });
  await seedEvidence(workspace.id, leadId, "HTTP_TO_HTTPS_REDIRECT", { redirects: false }, "HUMAN_VERIFIED");

  // Template (proprietário do workspace).
  await page.goto(`${workspace.base}/messages/templates`);
  await page.getByLabel("Nome").fill("Primeiro contato");
  await page.getByLabel("Assunto").fill("Sobre o site da {{empresa}}");
  await page
    .getByLabel("Texto")
    .fill("Olá, equipe da {{empresa}}!\n[[Vi pontos no site {{site}}:\n{{pontos_de_atencao}}]]\nPosso ajudar?");
  await page.getByRole("button", { name: "Criar template" }).click();
  await expect(page.getByText("Template criado.")).toBeVisible();

  // Rascunho a partir do lead: o trecho opcional aparece porque há evidência aprovada.
  await page.goto(`${workspace.base}/leads/${leadId}`);
  await page.getByLabel("Template").selectOption({ label: "Primeiro contato (E-mail, v1)" });
  await page.getByRole("button", { name: "Preparar mensagem" }).click();
  await expect(page).toHaveURL(/\/messages\?draft=/);
  await expect(page.getByText(/não leva para a versão segura/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Abrir no E-mail" })).toHaveAttribute("href", /^mailto:/);

  await page.getByRole("button", { name: "Confirmar envio" }).click();
  // O rascunho sai da lista e vira "enviada"; o follow-up sugerido aparece.
  await expect(page.getByText("Nenhum rascunho.", { exact: false })).toBeVisible();
  await expect(page.getByRole("link", { name: "Clínica Mensagem" })).toHaveCount(2); // follow-up + enviadas

  // Opt-out: bloqueia nova preparação e cancela o follow-up.
  await page.goto(`${workspace.base}/leads/${leadId}`);
  await page.getByText("Registrar opt-out (pediu para não ser contatado)").click();
  await page.getByLabel(/não dá para desfazer/).check();
  await page.getByRole("button", { name: "Registrar opt-out" }).click();
  await expect(page.getByText(/Contato bloqueado: este lead pediu para não ser contatado/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Preparar mensagem" })).toHaveCount(0);
  await page.goto(`${workspace.base}/messages`);
  await expect(page.getByText("Nenhum follow-up pendente.")).toBeVisible();
});

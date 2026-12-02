import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { api, expect, seedLead, settleAnimations, test } from "../support/fixtures";

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function seriousViolations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return result.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`);
}

test("tipo de trabalho: aceitar sugestão, trocar à mão, histórico e ícones no pipeline", async ({ page, workspace, profileId }) => {
  expect(profileId).toBeTruthy(); // perfil Dentistas SP com Site institucional e SEO
  const leadId = await seedLead(workspace.id, { name: "Clínica Tipo" });

  await page.goto(`${workspace.base}/leads/${leadId}`);
  const section = page.getByRole("region", { name: "Tipo de trabalho" });
  await expect(section.getByText("Sugestão do sistema")).toBeVisible();
  const suggested = section.getByRole("list", { name: "Tipos de trabalho sugeridos" });
  await expect(suggested.getByText("Site institucional")).toBeVisible();
  await expect(suggested.getByText("SEO")).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);

  await section.getByRole("button", { name: "Aceitar sugestão" }).click();
  const marked = section.getByRole("list", { name: "Tipos de trabalho marcados" });
  await expect(marked.getByRole("listitem").filter({ hasText: "Site institucional" })).toContainText("Sugestão aceita · por você");
  await expect(marked.getByRole("listitem")).toHaveCount(2);

  // Trocar: tira SEO, marca Impresso.
  await section.getByText("Trocar ou remover").click();
  await section.getByRole("checkbox", { name: "SEO" }).uncheck();
  await section.getByRole("checkbox", { name: "Impresso" }).check();
  await settleAnimations(page);
  expect(await seriousViolations(page)).toEqual([]);
  await section.getByRole("button", { name: "Salvar tipos de trabalho" }).click();
  await expect(marked.getByRole("listitem").filter({ hasText: "Impresso" })).toContainText("Escolha manual · por você");
  await expect(marked.getByRole("listitem").filter({ hasText: "SEO" })).toHaveCount(0);
  await expect(page.getByText("Você mudou o tipo de trabalho")).toBeVisible();
  await expect(page.getByText("Você aceitou a sugestão e mudou o tipo de trabalho")).toBeVisible();

  await page.goto(`${workspace.base}/pipeline`);
  const card = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: "Clínica Tipo" }) });
  const types = card.getByRole("list", { name: "Tipos de trabalho" });
  await expect(types.getByText("Site institucional")).toBeVisible();
  await expect(types.getByText("Impresso")).toBeVisible();
  // O ícone nunca aparece sozinho: é decorativo e o rótulo é texto.
  await expect(types.locator("svg[aria-hidden]")).toHaveCount(2);
  expect(await seriousViolations(page)).toEqual([]);
});

test("tipo de trabalho: conflito de edição avisa e não sobrescreve", async ({ page, workspace, user }) => {
  const leadId = await seedLead(workspace.id, { name: "Clínica Conflito", niche: "LAW" });
  await page.goto(`${workspace.base}/leads/${leadId}`);
  const section = page.getByRole("region", { name: "Tipo de trabalho" });
  await expect(section.getByText("Nenhum tipo de trabalho marcado.")).toBeVisible();
  await section.getByRole("checkbox", { name: "Outro" }).check();
  // Outra pessoa grava antes.
  await api(user, "PUT", `/v1/workspaces/${workspace.id}/leads/${leadId}/work-types`, { workTypes: ["BRANDING"], expected: [] });
  await section.getByRole("button", { name: "Salvar tipos de trabalho" }).click();
  await expect(section.getByRole("alert").filter({ hasText: /alterados por outra pessoa/ })).toBeVisible();
});

test("tabela de Leads: coluna e filtro por tipo de trabalho", async ({ page, workspace, user }) => {
  const printed = await seedLead(workspace.id, { name: "Gráfica Marcada", niche: "LAW" });
  await seedLead(workspace.id, { name: "Escritório Sem Tipo", niche: "LAW" });
  await api(user, "PUT", `/v1/workspaces/${workspace.id}/leads/${printed}/work-types`, { workTypes: ["PRINT", "SOCIAL_MEDIA"], expected: [] });

  await page.goto(`${workspace.base}/leads`);
  const table = page.getByRole("table");
  await expect(table.getByRole("columnheader", { name: "Tipo de trabalho" })).toBeVisible();
  const row = table.getByRole("row").filter({ hasText: "Gráfica Marcada" });
  await expect(row.getByRole("list", { name: "Tipos de trabalho" })).toContainText("Impresso");
  await expect(row.getByRole("list", { name: "Tipos de trabalho" })).toContainText("Gestão de redes sociais");

  await page.getByLabel("Tipo de trabalho").selectOption("PRINT");
  await page.getByRole("button", { name: "Filtrar" }).click();
  await expect(page).toHaveURL(/workType=PRINT/);
  await expect(table.getByRole("row").filter({ hasText: "Gráfica Marcada" })).toBeVisible();
  await expect(table.getByRole("row").filter({ hasText: "Escritório Sem Tipo" })).toHaveCount(0);
  await expect(page.getByLabel("Tipo de trabalho")).toHaveValue("PRINT");
  expect(await seriousViolations(page)).toEqual([]);

  await page.getByLabel("Tipo de trabalho").selectOption("OTHER");
  await page.getByRole("button", { name: "Filtrar" }).click();
  await expect(page.getByText("Nenhum lead com esses filtros")).toBeVisible();
});

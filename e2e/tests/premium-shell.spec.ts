import { api, expect, seedLead, test } from "../support/fixtures";

test("paleta de comandos: Ctrl+K abre, filtra telas, acha leads e navega", async ({ page, workspace }) => {
  const leadId = await seedLead(workspace.id, { name: "Clínica Paleta Azul" });
  await page.goto(workspace.base);
  await page.waitForLoadState("networkidle");

  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Paleta de comandos" });
  await expect(palette).toBeVisible();
  const box = palette.getByRole("combobox", { name: "Buscar telas, ações ou leads" });
  await expect(box).toBeFocused();

  await box.fill("pipe");
  await expect(palette.getByRole("option", { name: /Pipeline/ })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`${workspace.base}/pipeline`);

  // Busca de leads pelo nome (vai à API pela ação do servidor).
  await page.keyboard.press("Control+k");
  await box.fill("Paleta Azul");
  const hit = palette.getByRole("option", { name: /Clínica Paleta Azul/ });
  await expect(hit).toBeVisible();
  await hit.click();
  await expect(page).toHaveURL(`${workspace.base}/leads/${leadId}`);

  // Esc fecha.
  await page.keyboard.press("Control+k");
  await page.keyboard.press("Escape");
  await expect(palette).toBeHidden();
});

test("menu lateral recolhe para ícones e lembra depois de recarregar", async ({ page, workspace }) => {
  await page.goto(workspace.base);
  await page.waitForLoadState("networkidle");
  const shell = page.locator("#app-shell");
  await expect(shell).toHaveAttribute("data-sidebar", "expanded");

  await page.getByRole("button", { name: "Recolher menu lateral" }).click();
  await expect(shell).toHaveAttribute("data-sidebar", "collapsed");
  // Rótulos continuam acessíveis (sr-only), só somem visualmente.
  await expect(page.getByRole("navigation", { name: "Principal" }).getByRole("link", { name: "Leads" })).toBeVisible();

  // A dica do item fica na frente do conteúdo (não atrás dos cartões da página).
  const radar = page.getByRole("navigation", { name: "Principal" }).getByRole("link", { name: "Radar" });
  await radar.hover();
  const tip = await radar.evaluate((link) => ({
    content: getComputedStyle(link, "::after").content,
    // A barra lateral (sticky) é um contexto de empilhamento: precisa ficar acima do conteúdo.
    asideZ: Number(getComputedStyle(link.closest("aside") as Element).zIndex),
  }));
  expect(tip.content).toBe('"Radar"');
  expect(tip.asideZ).toBeGreaterThanOrEqual(40);

  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(shell).toHaveAttribute("data-sidebar", "collapsed");
  await page.getByRole("button", { name: "Expandir menu lateral" }).click();
  await expect(shell).toHaveAttribute("data-sidebar", "expanded");
});

test("visão geral: indicadores com atividade real da semana e gráfico navegável por teclado", async ({
  page,
  workspace,
  user,
}) => {
  const a = await seedLead(workspace.id, { name: "Clínica Atividade A" });
  await seedLead(workspace.id, { name: "Clínica Atividade B" });
  await api(user, "PATCH", `/v1/workspaces/${workspace.id}/leads/${a}/stage`, { stage: "CONTACTED", expectedVersion: 0 });

  await page.goto(workspace.base);
  await page.waitForLoadState("networkidle");
  const kpis = page.getByRole("region", { name: "Indicadores do pipeline" });
  await expect(kpis.getByRole("link", { name: /Leads.*2.*\+2 novos nesta semana/ })).toBeVisible();
  await expect(kpis.getByRole("link", { name: /Em contato.*1.*\+1 em contato nesta semana/ })).toBeVisible();

  const chart = page.getByRole("group", { name: /Leads novos por semana/ });
  await chart.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("radiogroup", { name: "Indicador do gráfico" })).toBeVisible();
  await page.getByRole("radio", { name: "Contatados" }).click();
  await expect(page.getByRole("radio", { name: "Contatados" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText("Contatados nas últimas 8 semanas")).toBeVisible();
});

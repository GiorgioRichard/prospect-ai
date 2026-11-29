import AxeBuilder from "@axe-core/playwright";
import { api, expect, seedEvidence, seedLead, settleAnimations, test } from "../support/fixtures";

const rootVar = (name: string) =>
  `getComputedStyle(document.documentElement).getPropertyValue("${name}").trim()`;

test("tema: sol/lua troca na hora e persiste depois de recarregar", async ({ page, workspace }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(workspace.base);
  const html = page.locator("html");
  await expect(html).not.toHaveAttribute("data-theme");
  expect(await page.evaluate(rootVar("--color-bg"))).toBe("#f5f6fa");

  await page.getByRole("button", { name: "Tema escuro" }).click();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("button", { name: "Tema escuro" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(await page.evaluate(rootVar("--color-bg"))).toBe("#0b0c12");

  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "dark");
  expect((await page.context().cookies()).find((c) => c.name === "pa-theme")?.value).toBe("dark");

  await page.getByRole("button", { name: "Tema claro" }).click();
  await expect(html).toHaveAttribute("data-theme", "light");
});

test("tema: sem escolha segue o sistema (escuro)", async ({ page, workspace }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(workspace.base);
  await expect(page.locator("html")).not.toHaveAttribute("data-theme");
  expect(await page.evaluate(rootVar("--color-bg"))).toBe("#0b0c12");
  await expect(page.getByRole("button", { name: "Tema escuro" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("acessibilidade no tema escuro (axe, WCAG 2.2 AA)", async ({ page, workspace, context }) => {
  await context.addCookies([{ name: "pa-theme", value: "dark", domain: "localhost", path: "/" }]);
  const leadId = await seedLead(workspace.id, {
    name: "Clínica Noturna",
    email: "n@clinica.example",
  });
  await seedEvidence(workspace.id, leadId, "HTTPS_VALID", { valid: false });
  const problems: string[] = [];
  for (const path of [
    "",
    "/radar",
    "/leads",
    `/leads/${leadId}`,
    "/pipeline",
    "/messages",
    "/evidences",
    "/settings/members",
    "/settings/appearance",
  ]) {
    await page.goto(`${workspace.base}${path}`);
    await settleAnimations(page);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const result = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    for (const v of result.violations.filter(
      (v) => v.impact === "serious" || v.impact === "critical",
    )) {
      problems.push(
        `${path || "/"}: ${v.id} (${v.nodes.length}) ${v.nodes[0]?.target.join(" ") ?? ""}`,
      );
    }
  }
  expect(problems).toEqual([]);
});

test("aparência: cor sem contraste bloqueia; cor boa salva e vale no workspace inteiro", async ({
  page,
  workspace,
  context,
}) => {
  await context.addCookies([{ name: "pa-theme", value: "light", domain: "localhost", path: "/" }]);
  await page.goto(`${workspace.base}/settings`);
  await expect(page).toHaveURL(/\/settings\/profiles$/);
  await page
    .getByRole("navigation", { name: "Seções de configurações" })
    .getByRole("link", { name: "Aparência" })
    .click();
  await expect(page.getByRole("heading", { name: "Aparência", level: 1 })).toBeVisible();

  const primary = page.getByLabel("Botões e destaque (tema claro)", { exact: true });
  const save = page.getByRole("button", { name: "Salvar cores" });

  await primary.fill("#fdba74");
  await expect(page.getByText(/Contraste baixo em links sobre os cartões \(claro\)/)).toBeVisible();
  await expect(primary).toHaveAttribute("aria-invalid", "true");
  await expect(save).toBeDisabled();

  await primary.fill("#1d4ed8");
  await expect(
    page.getByText("Todas as combinações atingem o contraste mínimo (WCAG AA)."),
  ).toBeVisible();
  await expect(save).toBeEnabled();
  await save.click();
  await expect(
    page.getByText("Aparência salva. As cores já valem para todo o workspace."),
  ).toBeVisible();

  // O <style nonce> do workspace passa pela CSP de produção e muda os tokens.
  await page.goto(`${workspace.base}/leads`);
  expect(await page.evaluate(rootVar("--color-primary"))).toBe("#1d4ed8");
  expect(await page.evaluate(rootVar("--color-primary-text"))).toBe("#ffffff");

  await page.goto(`${workspace.base}/settings/appearance`);
  await page.getByRole("button", { name: "Restaurar padrão" }).click();
  await expect(primary).toHaveValue("#4f46e5");
});

test("aparência: prévias de WhatsApp e e-mail HTML com template do workspace", async ({
  page,
  workspace,
  user,
}) => {
  await api(user, "POST", `/v1/workspaces/${workspace.id}/message-templates`, {
    name: "Primeiro contato WhatsApp",
    channel: "WHATSAPP",
    body: "Olá, *{{empresa}}*! Vi o site _{{site}}_.",
  });
  await page.goto(`${workspace.base}/settings/appearance`);
  const preview = page.getByRole("region", { name: "Prévia" });
  await expect(
    preview.getByText("Template “Primeiro contato WhatsApp”", { exact: false }),
  ).toBeVisible();
  await expect(preview.locator("strong", { hasText: "Clínica Exemplo" })).toBeVisible();
  await expect(preview.locator("em", { hasText: "clinicaexemplo.com.br" })).toBeVisible();

  await preview.getByRole("button", { name: "E-mail HTML" }).click();
  await expect(preview.getByRole("button", { name: "E-mail HTML" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(preview.getByText("Responder", { exact: true })).toBeVisible();
  await expect(preview.getByText(/Assunto:/)).toBeVisible();
  await expect(preview.getByRole("button", { name: "Copiar HTML do e-mail" })).toBeEnabled();
});

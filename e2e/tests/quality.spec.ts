import AxeBuilder from "@axe-core/playwright";
import { expect, seedEvidence, seedLead, test, settleAnimations } from "../support/fixtures";

const PAGES = [
  "",
  "/pilot",
  "/radar",
  "/search",
  "/leads",
  "/pipeline",
  "/messages",
  "/messages/templates",
  "/diagnostics",
  "/evidences",
  "/settings/profiles",
  "/settings/members",
  "/settings/suppression",
  "/settings/appearance",
  "/settings/backup",
  "/support",
];

test("acessibilidade (axe, WCAG 2.2 AA): sem violações sérias ou críticas nas telas principais", async ({ page, workspace }) => {
  const leadId = await seedLead(workspace.id, { name: "Clínica Acessível", email: "a@clinica.example" });
  await seedEvidence(workspace.id, leadId, "HTTPS_VALID", { valid: false });
  const problems: string[] = [];
  for (const path of [...PAGES, `/leads/${leadId}`]) {
    await page.goto(`${workspace.base}${path}`);
    await settleAnimations(page);
    const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(result.passes.length, `axe não analisou ${path}`).toBeGreaterThan(10);
    for (const v of result.violations.filter((v) => v.impact === "serious" || v.impact === "critical")) {
      problems.push(`${path || "/"}: ${v.id} (${v.nodes.length}) ${v.nodes[0]?.target.join(" ") ?? ""}`);
    }
  }
  expect(problems).toEqual([]);
});

test("nome vindo de fonte externa com HTML aparece como texto (sem XSS)", async ({ page, workspace }) => {
  const evil = `<img src=x onerror="window.__xss=1"><script>window.__xss=1</script>`;
  const leadId = await seedLead(workspace.id, { name: evil });
  for (const path of ["/leads", `/leads/${leadId}`, "/pipeline"]) {
    await page.goto(`${workspace.base}${path}`);
    await expect(page.getByText(evil).first()).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  }
});

test("teclado: pular para o conteúdo e foco visível", async ({ page, workspace }) => {
  await page.goto(`${workspace.base}/leads`);
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Pular para o conteúdo" });
  await expect(skip).toBeFocused();
  const outline = await skip.evaluate((el) => {
    const s = getComputedStyle(el);
    return { style: s.outlineStyle, width: parseFloat(s.outlineWidth), shadow: s.boxShadow };
  });
  expect(outline.style !== "none" && outline.width > 0 ? true : outline.shadow !== "none").toBe(true);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#conteudo$/);
});

test("cabeçalhos de segurança da web (build de produção)", async ({ page, workspace }) => {
  const res = await page.goto(workspace.base);
  const h = res?.headers() ?? {};
  const csp = h["content-security-policy"] ?? "";
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("object-src 'none'");
  expect(csp).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
  expect(csp).not.toContain("unsafe-inline");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["cross-origin-opener-policy"]).toBe("same-origin");
  expect(h["strict-transport-security"]).toContain("max-age=63072000");
  expect(h["x-powered-by"]).toBeUndefined();
});

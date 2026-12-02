/**
 * E19 (ADR-014): convite por e-mail, cadastro com senha e confirmação, login por senha,
 * recuperação de senha, matrícula e desafio 2FA (TOTP) e bloqueio de Proprietário/Admin sem 2FA.
 * Tudo contra o Supabase falso (e2e/fake-services.mjs).
 */
import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { E2E } from "../support/env";
import { api, expect, hasNoHorizontalScroll, lastMail, settleAnimations, signIn, test, totpCode } from "../support/fixtures";

const STRONG = "cavalo bateria grampo correto";
const NEWER = "outra frase longa para entrar";

async function expectAccessible(page: Page, label: string) {
  await settleAnimations(page);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  const serious = result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${label}: ${v.id} ${v.nodes[0]?.target.join(" ") ?? ""}`);
  expect(serious).toEqual([]);
}

async function expectFitsPhone(page: Page) {
  const original = page.viewportSize();
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await hasNoHorizontalScroll(page)).toBe(true);
  if (original) await page.setViewportSize(original);
}

const uniqueEmail = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}@example.test`;

test("convite: Proprietário convida, a pessoa cria senha, confirma o e-mail e aceita", async ({ page, browser, workspace }) => {
  const email = uniqueEmail("convidada");
  await page.goto(`${workspace.base}/settings/members`);
  await page.getByLabel("E-mail").fill(email);
  await page.locator("#invite-role").selectOption("MEMBER");
  await page.getByRole("button", { name: "Gerar convite" }).click();
  const link = await page.getByLabel("Link do convite").inputValue();
  expect(link).toMatch(/\/convite\/[A-Za-z0-9_-]{43}$/);
  await expect(page.getByRole("table", { name: /Convites pendentes/ }).getByText(email)).toBeVisible();
  await expectAccessible(page, "membros com convite");

  const guest = await browser.newContext();
  const invitee = await guest.newPage();
  await invitee.goto(link);
  await expect(invitee.getByRole("heading", { level: 1, name: /Convite para/ })).toBeVisible();
  await expect(invitee.getByText(email, { exact: true })).toBeVisible();
  await expectAccessible(invitee, "convite sem sessão");
  await expectFitsPhone(invitee);

  // Política local de senha antes de chamar o Supabase.
  await invitee.getByLabel("Senha nova", { exact: true }).fill("curta");
  await invitee.getByLabel("Repita a senha nova").fill("curta");
  await invitee.getByRole("button", { name: "Criar conta" }).click();
  await expect(invitee.getByRole("alert").filter({ hasText: "Use pelo menos 12 caracteres" })).toBeVisible();
  // Senha vazada (proteção do Supabase simulada no serviço falso).
  await invitee.getByLabel("Senha nova", { exact: true }).fill("senha-vazada-conhecida");
  await invitee.getByLabel("Repita a senha nova").fill("senha-vazada-conhecida");
  await invitee.getByRole("button", { name: "Criar conta" }).click();
  await expect(invitee.getByText(/vazamentos conhecidos/)).toBeVisible();

  await invitee.getByLabel("Senha nova", { exact: true }).fill(STRONG);
  await invitee.getByLabel("Repita a senha nova").fill(STRONG);
  await invitee.getByRole("button", { name: "Criar conta" }).click();
  await expect(invitee.getByText(/Enviamos um link de confirmação/)).toBeVisible();

  const mail = await lastMail(email);
  expect(mail.type).toBe("signup");
  await invitee.goto(`/auth/confirm?token_hash=${mail.token_hash}&type=signup`);
  await expect(invitee).toHaveURL(/\/convite\//);
  await invitee.getByRole("button", { name: "Aceitar convite" }).click();
  await expect(invitee).toHaveURL(new RegExp(`/w/${workspace.id}`));
  await expect(invitee.getByRole("heading", { level: 1, name: "Visão geral" })).toBeVisible();

  // Uso único: o mesmo link não serve de novo.
  await invitee.goto(link);
  await expect(invitee.getByRole("heading", { level: 1, name: "Convite indisponível" })).toBeVisible();
  await guest.close();
});

test("convite revogado deixa de funcionar e outro e-mail logado não aceita", async ({ page, browser, user, workspace }) => {
  const created = await api<{ token: string; invitation: { id: string } }>(user, "POST", `/v1/workspaces/${workspace.id}/invitations`, {
    email: uniqueEmail("alvo"),
    role: "VIEWER",
  });
  const intruder = await browser.newContext();
  await signIn(intruder, randomUUID(), { email: uniqueEmail("intrusa") });
  const other = await intruder.newPage();
  await other.goto(`/convite/${created.token}`);
  await expect(other.getByRole("heading", { level: 1, name: "Convite para outro e-mail" })).toBeVisible();
  await expect(other.getByRole("button", { name: "Aceitar convite" })).toHaveCount(0);
  await intruder.close();

  await page.goto(`${workspace.base}/settings/members`);
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: /Revogar convite de/ }).click();
  await expect(page.getByRole("button", { name: /Revogar convite de/ })).toHaveCount(0);
  await page.goto(`/convite/${created.token}`);
  await expect(page.getByRole("heading", { level: 1, name: "Convite indisponível" })).toBeVisible();
});

test("senha: login, erro neutro, recuperação e troca em Minha conta", async ({ browser, user, workspace }) => {
  // Cria a conta com senha pelo convite (via API + telas mínimas).
  const email = uniqueEmail("senha");
  const created = await api<{ token: string }>(user, "POST", `/v1/workspaces/${workspace.id}/invitations`, { email, role: "MEMBER" });
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`/convite/${created.token}`);
  await page.getByLabel("Senha nova", { exact: true }).fill(STRONG);
  await page.getByLabel("Repita a senha nova").fill(STRONG);
  await page.getByRole("button", { name: "Criar conta" }).click();
  await expect(page.getByText(/Enviamos um link de confirmação/)).toBeVisible();
  await page.goto(`/auth/confirm?token_hash=${(await lastMail(email)).token_hash}&type=signup`);
  await page.getByRole("button", { name: "Aceitar convite" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${workspace.id}`));
  await ctx.clearCookies();

  await page.goto("/login");
  await expectAccessible(page, "login");
  await page.getByLabel("E-mail", { exact: true }).first().fill(email);
  await page.getByLabel("Senha", { exact: true }).fill("senha errada qualquer");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByText(/Não foi possível entrar com esses dados/)).toBeVisible();
  // E-mail inexistente recebe exatamente a mesma mensagem (sem enumeração).
  // (o React limpa o formulário após cada envio: preenche de novo)
  await page.getByLabel("E-mail", { exact: true }).first().fill(uniqueEmail("ninguem"));
  await page.getByLabel("Senha", { exact: true }).fill("senha errada qualquer");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByText(/Não foi possível entrar com esses dados/)).toBeVisible();

  await page.getByLabel("E-mail", { exact: true }).first().fill(email);
  await page.getByLabel("Senha", { exact: true }).fill(STRONG);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${workspace.id}`));
  await ctx.clearCookies();

  // Esqueci a senha → link do e-mail → Minha conta → senha nova.
  await page.goto("/login/recuperar");
  await expectAccessible(page, "recuperar senha");
  await expectFitsPhone(page);
  await page.getByLabel("E-mail").fill(email);
  await page.getByRole("button", { name: "Enviar link de recuperação" }).click();
  await expect(page.getByText(/Se houver uma conta com esse e-mail/)).toBeVisible();
  const recovery = await lastMail(email);
  expect(recovery.type).toBe("recovery");
  await page.goto(`/auth/confirm?token_hash=${recovery.token_hash}&type=recovery`);
  await expect(page).toHaveURL(/\/conta\?recuperacao=1/);
  await expect(page.getByText("Link de recuperação confirmado")).toBeVisible();
  await expectAccessible(page, "minha conta");
  await expectFitsPhone(page);
  await page.getByLabel("Senha nova", { exact: true }).fill(NEWER);
  await page.getByLabel("Repita a senha nova").fill(NEWER);
  await page.getByRole("button", { name: "Salvar senha" }).click();
  await expect(page.getByText("Senha salva.")).toBeVisible();

  await ctx.clearCookies();
  await page.goto("/login");
  await page.getByLabel("E-mail", { exact: true }).first().fill(email);
  await page.getByLabel("Senha", { exact: true }).fill(NEWER);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${workspace.id}`));
  await ctx.close();
});

test("2FA: Proprietário sem 2FA é bloqueado (web e API), ativa o app e passa pelo desafio no login", async ({ page, context, browser }) => {
  const email = uniqueEmail("dona");
  const owner = await signIn(context, randomUUID(), { email, aal: "aal1" });
  const ws = await api<{ id: string }>(owner, "POST", "/v1/workspaces", { name: `2FA ${randomUUID().slice(0, 6)}` });

  // API: escrita de OWNER sem aal2 → 403 MFA_REQUIRED; leitura continua.
  const blocked = await fetch(`${E2E.apiUrl}/v1/workspaces/${ws.id}/invitations`, {
    method: "POST",
    headers: { Authorization: `Bearer ${owner.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ email: uniqueEmail("x"), role: "MEMBER" }),
  });
  expect(blocked.status).toBe(403);
  expect(((await blocked.json()) as { details?: { reason?: string } }).details?.reason).toBe("MFA_REQUIRED");
  const read = await fetch(`${E2E.apiUrl}/v1/workspaces/${ws.id}`, { headers: { Authorization: `Bearer ${owner.token}` } });
  expect(read.status).toBe(200);

  // Web: rotas do workspace levam à configuração obrigatória.
  await page.goto(`/w/${ws.id}/leads`);
  await expect(page).toHaveURL(/\/conta\/2fa\?obrigatorio=1/);
  await expect(page.getByText(/precisam da verificação em duas etapas/)).toBeVisible();
  await expectAccessible(page, "2FA obrigatório");
  await expectFitsPhone(page);

  await page.getByRole("button", { name: "Configurar app autenticador" }).click();
  await expect(page.getByRole("img", { name: /QR code/ })).toBeVisible();
  const secret = (await page.getByTestId("totp-secret").textContent())?.trim() ?? "";
  expect(secret).toMatch(/^[A-Z2-7]{16,}$/);
  await expectAccessible(page, "matrícula 2FA");
  await page.getByLabel("Código de 6 dígitos").fill("000000");
  await page.getByRole("button", { name: "Ativar verificação em duas etapas" }).click();
  await expect(page.getByText(/Código inválido ou expirado/)).toBeVisible();
  await page.getByLabel("Código de 6 dígitos").fill(await totpCode(secret));
  await page.getByRole("button", { name: "Ativar verificação em duas etapas" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${ws.id}$`));
  await expect(page.getByRole("heading", { level: 1, name: "Visão geral" })).toBeVisible();

  // Sessão AAL2: cria senha em Minha conta para testar o desafio no próximo login.
  await page.goto("/conta");
  await page.getByLabel("Senha nova", { exact: true }).fill(STRONG);
  await page.getByLabel("Repita a senha nova").fill(STRONG);
  await page.getByRole("button", { name: "Salvar senha" }).click();
  await expect(page.getByText("Senha salva.")).toBeVisible();

  const fresh = await browser.newContext();
  const login = await fresh.newPage();
  await login.goto(`/login?next=${encodeURIComponent(`/w/${ws.id}/leads`)}`);
  await login.getByLabel("E-mail", { exact: true }).first().fill(email);
  await login.getByLabel("Senha", { exact: true }).fill(STRONG);
  await login.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(login).toHaveURL(/\/login\/2fa/);
  await expectAccessible(login, "desafio 2FA");
  await expectFitsPhone(login);
  // Sem o código, nenhuma outra página abre.
  await login.goto(`/w/${ws.id}`);
  await expect(login).toHaveURL(/\/login\/2fa/);
  await login.getByLabel("Código de 6 dígitos").fill("123456");
  await login.getByRole("button", { name: "Confirmar e entrar" }).click();
  await expect(login.getByText(/Código inválido ou expirado/)).toBeVisible();
  await login.getByLabel("Código de 6 dígitos").fill(await totpCode(secret));
  await login.getByRole("button", { name: "Confirmar e entrar" }).click();
  await expect(login).toHaveURL(new RegExp(`/w/${ws.id}`));
  await expect(login.getByRole("heading", { level: 1 })).toBeVisible();
  await fresh.close();
});

test("Membro sem 2FA usa o workspace normalmente", async ({ browser, user, workspace }) => {
  const ctx = await browser.newContext();
  const member = await signIn(ctx, randomUUID(), { aal: "aal1" });
  await api(user, "POST", `/v1/workspaces/${workspace.id}/members`, { userId: member.id, role: "MEMBER" });
  const page = await ctx.newPage();
  await page.goto(workspace.base);
  await expect(page.getByRole("heading", { level: 1, name: "Visão geral" })).toBeVisible();
  await ctx.close();
});

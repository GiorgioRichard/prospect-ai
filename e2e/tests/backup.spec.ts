import { readFile, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { api, expect, seedLead, sql, test, waitForJobs } from "../support/fixtures";

/** E17: exportar o backup de um workspace e restaurar em outro, com prévia e confirmação. */
test("backup: exportar, conferir a prévia e restaurar em outro workspace", async ({ page, user, workspace, profileId }, testInfo) => {
  expect(profileId).toBeTruthy();
  const leadId = await seedLead(workspace.id, { name: "Clínica do Backup", email: "contato@backup.example", phone: "+5511987654321" });
  await api(user, "POST", `/v1/workspaces/${workspace.id}/leads/${leadId}/notes`, { text: "Ligar depois das 14h" });
  await api(user, "POST", `/v1/workspaces/${workspace.id}/leads/${leadId}/opt-out`, {});

  // Exportar
  await page.goto(`${workspace.base}/settings/backup`);
  await expect(page.getByRole("heading", { level: 1, name: "Backup" })).toBeVisible();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("link", { name: "Baixar backup" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^prospect-ai-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const path = testInfo.outputPath("backup.json");
  await download.saveAs(path);
  const file = JSON.parse(await readFile(path, "utf8")) as { schemaVersion: number; counts: { profiles: number; leads: number; events: number } };
  expect(file.schemaVersion).toBe(1);
  expect(file.counts).toMatchObject({ profiles: 1, leads: 1, events: 1 });

  // Arquivo adulterado é recusado na prévia
  const target = await api<{ id: string }>(user, "POST", "/v1/workspaces", { name: `Destino ${randomUUID().slice(0, 6)}` });
  await page.goto(`/w/${target.id}/settings/backup`);
  const tampered = testInfo.outputPath("adulterado.json");
  await writeFile(tampered, (await readFile(path, "utf8")).replace("Clínica do Backup", "Clínica Trocada"));
  await page.getByLabel("Arquivo de backup (.json)").setInputFiles(tampered);
  await page.getByRole("button", { name: "Ver prévia" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "checksum" })).toBeVisible();

  // Prévia e restauração
  await page.getByLabel("Arquivo de backup (.json)").setInputFiles(path);
  await page.getByRole("button", { name: "Ver prévia" }).click();
  await expect(page.getByRole("heading", { name: "Prévia da restauração" })).toBeVisible();
  const leadsRow = page.getByRole("row", { name: /^Leads/ });
  await expect(leadsRow.getByRole("cell")).toHaveText(["1", "1", "0"]);
  await expect(page.getByText("1 leads pediram para não ser contatados")).toBeVisible();
  // Nada gravado ainda.
  expect((await sql<{ n: number }>(`SELECT count(*)::int AS n FROM "Lead" WHERE "organizationId" = $1`, [target.id])).rows[0]?.n).toBe(0);

  await page.getByRole("radio", { name: /Completar campos vazios/ }).check();
  await page.getByRole("checkbox", { name: /Confirmo a restauração/ }).check();
  await page.getByRole("button", { name: "Restaurar backup" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${target.id}/jobs/`));
  await expect(page.getByRole("heading", { level: 1, name: "Restauração de backup" })).toBeVisible();
  await waitForJobs(target.id);
  await page.reload();
  await expect(page.getByText("Leads: 1 novos")).toBeVisible();
  // E-mail e telefone do lead com opt-out.
  await expect(page.getByText("2 supressões de contato recriadas")).toBeVisible();

  // O lead restaurado traz a nota e o registro da restauração no histórico.
  await page.getByRole("link", { name: "Ver leads" }).click();
  await page.getByRole("link", { name: "Clínica do Backup" }).first().click();
  await expect(page.getByText("Nota restaurada do backup")).toBeVisible();
  await expect(page.getByText("Ligar depois das 14h")).toBeVisible();
  await expect(page.getByText(/restaurou este lead de um backup/)).toBeVisible();
});

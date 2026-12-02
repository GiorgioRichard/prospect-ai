/**
 * Testes de ponta a ponta (E11b): web, API, worker e serviços falsos (Supabase Auth e Overpass)
 * sobre o banco de testes. Rodar depois de `npm run build` (o web sobe com `next start`).
 */
import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";
import { E2E } from "./e2e/support/env";

if (existsSync(".env")) process.loadEnvFile(".env");

const appEnv = {
  APP_DATABASE_URL: E2E.appDatabaseUrl(),
  SUPABASE_JWT_ISSUER: `${E2E.authUrl}/auth/v1`,
  SUPABASE_JWKS_URL: `${E2E.authUrl}/auth/v1/.well-known/jwks.json`,
  SUPPRESSION_HMAC_KEY: E2E.suppressionKey,
  // Chave publicável falsa: a API consulta /auth/v1/user do Supabase falso no aceite de convite.
  SUPABASE_PUBLISHABLE_KEY: "e2e-publishable-key",
};

export default defineConfig({
  testDir: "e2e/tests",
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]] : "list",
  globalSetup: "./e2e/global-setup.ts",
  globalTeardown: "./e2e/global-teardown.ts",
  use: {
    baseURL: E2E.webUrl,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] }, testIgnore: /mobile\.spec\.ts/ },
    { name: "mobile", use: { ...devices["Pixel 7"], viewport: { width: 375, height: 812 } }, testMatch: /(mobile|screenshots)\.spec\.ts/ },
  ],
  webServer: [
    {
      command: "node e2e/fake-services.mjs",
      url: `${E2E.authUrl}/health`,
      reuseExistingServer: false,
      env: { FAKE_AUTH_PORT: String(E2E.authPort), FAKE_OVERPASS_PORT: String(E2E.overpassPort) },
    },
    {
      command: "npm exec -w @prospect-ai/api -- tsx src/server.ts",
      url: `${E2E.apiUrl}/health`,
      reuseExistingServer: false,
      env: { ...appEnv, PORT: String(E2E.apiPort) },
    },
    {
      command: `npm run start -w @prospect-ai/web -- -p ${E2E.webPort}`,
      url: `${E2E.webUrl}/login`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        API_URL: E2E.apiUrl,
        APP_URL: E2E.webUrl,
        SUPABASE_URL: E2E.authUrl,
        SUPABASE_PUBLISHABLE_KEY: "e2e-publishable-key",
      },
    },
  ],
});

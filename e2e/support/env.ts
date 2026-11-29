/** Endereços e segredos SÓ de teste (nenhum é segredo real). */
const authPort = 54321;
const overpassPort = 54322;
const apiPort = 4100;
const webPort = 3100;

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} é obrigatória para os testes de ponta a ponta (ver README)`);
  return value;
}

export const E2E = {
  authUrl: `http://localhost:${authPort}`,
  overpassUrl: `http://localhost:${overpassPort}/api/interpreter`,
  apiPort,
  apiUrl: `http://localhost:${apiPort}`,
  webPort,
  webUrl: `http://localhost:${webPort}`,
  suppressionKey: "e2e-suppression-key-0123456789abcdef",
  ownerDatabaseUrl: () => required("TEST_DATABASE_URL"),
  appDatabaseUrl: () => required("TEST_APP_DATABASE_URL"),
} as const;

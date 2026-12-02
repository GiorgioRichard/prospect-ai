/** Endereços e segredos SÓ de teste (nenhum é segredo real). */
// E2E_PORT_OFFSET desloca todas as portas, para rodar duas suítes ao mesmo tempo na mesma máquina
// (cada uma com seu banco TEST_DATABASE_URL próprio). Padrão 0: portas de sempre.
const offset = Number.parseInt(process.env["E2E_PORT_OFFSET"] ?? "0", 10) || 0;
const authPort = 54321 + offset;
const overpassPort = 54322 + offset;
const apiPort = 4100 + offset;
const webPort = 3100 + offset;

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} é obrigatória para os testes de ponta a ponta (ver README)`);
  return value;
}

export const E2E = {
  authPort,
  overpassPort,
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

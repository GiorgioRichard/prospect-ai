import type { PrismaClient } from "@prospect-ai/db";

/**
 * Marca como EXPIRED as evidências vencidas de todos os workspaces e registra no histórico (E06).
 * Roda fora de contexto de usuário: a função é SECURITY DEFINER e só altera estado.
 */
export async function expireEvidences(prisma: PrismaClient, limit = 5000): Promise<number> {
  const rows = await prisma.$queryRaw<{ n: number }[]>`SELECT app.expire_evidences(${limit}::int) AS n`;
  return rows[0]?.n ?? 0;
}

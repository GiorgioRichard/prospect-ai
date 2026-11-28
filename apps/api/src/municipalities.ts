import { Router } from "express";
import {
  municipalityLookupQuerySchema,
  municipalitySearchQuerySchema,
  type Municipality,
} from "@prospect-ai/contracts";
import { Prisma, withUserContext, type PrismaClient } from "@prospect-ai/db";
import { normalizeSearchText } from "@prospect-ai/domain";
import { getUserId } from "./auth.js";
import { parseInput } from "./validation.js";

/** Escapa curingas do LIKE para que a busca trate o texto literalmente. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export function createMunicipalitiesRouter(prisma: PrismaClient): Router {
  const router = Router();

  /** Nomes de municípios por código IBGE (ex.: exibir cidades de um job). */
  router.get("/lookup", async (req, res) => {
    const userId = getUserId(res);
    const { ids } = parseInput(municipalityLookupQuerySchema, req.query);
    const items = await withUserContext(prisma, userId, (tx) =>
      tx.municipality.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, uf: true }, orderBy: { name: "asc" } }),
    );
    res.json({ items: items.map((m) => ({ ...m, uf: m.uf.trim() })) });
  });

  /** Autocompletar: prefixo do nome primeiro, depois início de palavra. */
  router.get("/", async (req, res) => {
    const userId = getUserId(res);
    const query = parseInput(municipalitySearchQuerySchema, req.query);
    const term = escapeLike(normalizeSearchText(query.query));
    const ufFilter = query.uf ? Prisma.sql`AND "uf" = ${query.uf}` : Prisma.empty;

    const items = await withUserContext(prisma, userId, (tx) =>
      tx.$queryRaw<Municipality[]>`
        SELECT "id", "name", "uf" FROM "Municipality"
        WHERE ("nameNormalized" LIKE ${`${term}%`} OR "nameNormalized" LIKE ${`% ${term}%`})
          ${ufFilter}
        ORDER BY ("nameNormalized" LIKE ${`${term}%`}) DESC, "name" ASC, "uf" ASC
        LIMIT ${query.limit}`,
    );

    res.json({ items: items.map((m) => ({ id: m.id, name: m.name, uf: m.uf.trim() })) });
  });

  return router;
}

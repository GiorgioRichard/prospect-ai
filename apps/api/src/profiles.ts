import { Router } from "express";
import { z } from "zod";
import {
  createProfileBodySchema,
  paginationQuerySchema,
  updateProfileBodySchema,
  type CommercialProfile,
  type Page,
} from "@prospect-ai/contracts";
import { isUniqueViolation, withUserContext, type PrismaClient, type TenantTx } from "@prospect-ai/db";
import { canManageProfiles, type NicheCode, type ServiceCode } from "@prospect-ai/domain";
import { getUserId } from "./auth.js";
import { HttpError } from "./http-error.js";
import { decodeCursor, toPage } from "./pagination.js";
import { requireActorRole } from "./tenant.js";
import { parseInput } from "./validation.js";

const workspaceParamsSchema = z.object({ workspaceId: z.uuid() });
const profileParamsSchema = z.object({ workspaceId: z.uuid(), profileId: z.uuid() });

const PROFILE_SELECT = {
  id: true,
  name: true,
  services: true,
  niches: true,
  version: true,
  createdAt: true,
  updatedAt: true,
  regions: { select: { municipality: { select: { id: true, name: true, uf: true } } } },
} as const;

interface ProfileRow {
  id: string;
  name: string;
  services: string[];
  niches: string[];
  version: number;
  createdAt: Date;
  updatedAt: Date;
  regions: { municipality: { id: number; name: string; uf: string } }[];
}

function toProfile(row: ProfileRow): CommercialProfile {
  return {
    id: row.id,
    name: row.name,
    // Códigos gravados só passam pela API, que valida contra o catálogo.
    services: row.services as ServiceCode[],
    niches: row.niches as NicheCode[],
    regions: row.regions
      .map((r) => r.municipality)
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR") || a.uf.localeCompare(b.uf)),
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function requireManager(tx: TenantTx, workspaceId: string, userId: string): Promise<void> {
  const role = await requireActorRole(tx, workspaceId, userId);
  if (!canManageProfiles(role)) {
    throw new HttpError("FORBIDDEN", "Apenas proprietários e administradores gerenciam perfis comerciais");
  }
}

async function assertMunicipalitiesExist(tx: TenantTx, ids: number[]): Promise<void> {
  const found = await tx.municipality.count({ where: { id: { in: ids } } });
  if (found !== ids.length) {
    throw new HttpError("INVALID_INPUT", "Há cidades inválidas na seleção", [{ path: "municipalityIds" }]);
  }
}

function nameConflict(err: unknown): never {
  if (isUniqueViolation(err)) throw new HttpError("CONFLICT", "Já existe um perfil com esse nome neste workspace");
  throw err;
}

export function createProfilesRouter(prisma: PrismaClient): Router {
  const router = Router({ mergeParams: true });

  router.get("/", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const query = parseInput(paginationQuerySchema, req.query);
    const after = decodeCursor(query.cursor);

    const rows = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      return tx.commercialProfile.findMany({
        where: { organizationId: workspaceId, ...(after ? { id: { gt: after } } : {}) },
        orderBy: { id: "asc" },
        take: query.limit + 1,
        select: PROFILE_SELECT,
      });
    });

    const page = toPage(rows, query.limit, (row) => row.id);
    const body: Page<CommercialProfile> = { items: page.items.map(toProfile), nextCursor: page.nextCursor };
    res.json(body);
  });

  router.post("/", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const input = parseInput(createProfileBodySchema, req.body);

    const row = await withUserContext(prisma, userId, async (tx) => {
      await requireManager(tx, workspaceId, userId);
      await assertMunicipalitiesExist(tx, input.municipalityIds);
      return tx.commercialProfile
        .create({
          data: {
            organizationId: workspaceId,
            name: input.name,
            services: input.services,
            niches: input.niches,
            createdBy: userId,
            updatedBy: userId,
            regions: {
              create: input.municipalityIds.map((municipalityId) => ({ municipalityId })),
            },
          },
          select: PROFILE_SELECT,
        })
        .catch(nameConflict);
    });
    res.status(201).json(toProfile(row));
  });

  router.get("/:profileId", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, profileId } = parseInput(profileParamsSchema, req.params);

    const row = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      return tx.commercialProfile.findFirst({
        where: { id: profileId, organizationId: workspaceId },
        select: PROFILE_SELECT,
      });
    });
    if (!row) throw new HttpError("NOT_FOUND", "Perfil não encontrado");
    res.json(toProfile(row));
  });

  router.patch("/:profileId", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, profileId } = parseInput(profileParamsSchema, req.params);
    const input = parseInput(updateProfileBodySchema, req.body);

    const row = await withUserContext(prisma, userId, async (tx) => {
      await requireManager(tx, workspaceId, userId);
      if (input.municipalityIds) await assertMunicipalitiesExist(tx, input.municipalityIds);

      // Concorrência otimista: só atualiza se a versão for a esperada.
      const updated = await tx.commercialProfile
        .updateMany({
          where: { id: profileId, organizationId: workspaceId, version: input.expectedVersion },
          data: {
            ...(input.name === undefined ? {} : { name: input.name }),
            ...(input.services === undefined ? {} : { services: input.services }),
            ...(input.niches === undefined ? {} : { niches: input.niches }),
            updatedBy: userId,
            version: { increment: 1 },
          },
        })
        .catch(nameConflict);

      if (updated.count === 0) {
        const exists = await tx.commercialProfile.count({ where: { id: profileId, organizationId: workspaceId } });
        if (exists === 0) throw new HttpError("NOT_FOUND", "Perfil não encontrado");
        throw new HttpError("CONFLICT", "O perfil foi alterado por outra pessoa. Recarregue e tente de novo.");
      }

      if (input.municipalityIds) {
        await tx.profileRegion.deleteMany({ where: { profileId, organizationId: workspaceId } });
        await tx.profileRegion.createMany({
          data: input.municipalityIds.map((municipalityId) => ({
            organizationId: workspaceId,
            profileId,
            municipalityId,
          })),
        });
      }

      return tx.commercialProfile.findFirstOrThrow({
        where: { id: profileId, organizationId: workspaceId },
        select: PROFILE_SELECT,
      });
    });
    res.json(toProfile(row));
  });

  router.delete("/:profileId", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, profileId } = parseInput(profileParamsSchema, req.params);

    await withUserContext(prisma, userId, async (tx) => {
      await requireManager(tx, workspaceId, userId);
      const deleted = await tx.commercialProfile.deleteMany({ where: { id: profileId, organizationId: workspaceId } });
      if (deleted.count === 0) throw new HttpError("NOT_FOUND", "Perfil não encontrado");
    });
    res.status(204).end();
  });

  return router;
}

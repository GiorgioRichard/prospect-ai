import { Router } from "express";
import { z } from "zod";
import { updateAppearanceBodySchema, type Appearance } from "@prospect-ai/contracts";
import { withUserContext, type PrismaClient } from "@prospect-ai/db";
import {
  APPEARANCE_FIELD_LABELS,
  DEFAULT_APPEARANCE,
  canManageMembers,
  failedContrast,
  formatRatio,
  type AppearanceColors,
} from "@prospect-ai/domain";
import { getUserId } from "./auth.js";
import { HttpError } from "./http-error.js";
import { requireActorRole } from "./tenant.js";
import { parseInput } from "./validation.js";

const workspaceParamsSchema = z.object({ workspaceId: z.uuid() });

const APPEARANCE_SELECT = {
  lightBackground: true,
  lightPrimary: true,
  darkBackground: true,
  darkPrimary: true,
  emailHeader: true,
  emailAccent: true,
  updatedAt: true,
} as const;

type AppearanceRow = AppearanceColors & { updatedAt: Date };

function toAppearance(row: AppearanceRow | null): Appearance {
  if (!row) return { colors: { ...DEFAULT_APPEARANCE }, isDefault: true, updatedAt: null };
  const { updatedAt, ...colors } = row;
  return { colors, isDefault: false, updatedAt: updatedAt.toISOString() };
}

/** Aparência por workspace (E16, ADR-012): leitura por membros, escrita por OWNER/ADMIN. */
export function createAppearanceRouter(prisma: PrismaClient): Router {
  const router = Router({ mergeParams: true });

  router.get("/appearance", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const row = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      return tx.workspaceAppearance.findUnique({
        where: { organizationId: workspaceId },
        select: APPEARANCE_SELECT,
      });
    });
    res.json(toAppearance(row));
  });

  router.put("/appearance", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const colors = parseInput(updateAppearanceBodySchema, req.body);

    const failed = failedContrast(colors);
    if (failed.length > 0) {
      throw new HttpError(
        "INVALID_INPUT",
        `Contraste insuficiente: ${failed[0]?.pair} (${formatRatio(failed[0]?.ratio ?? 0)}; mínimo 4,5:1)`,
        failed.map((f) => ({
          path: f.field,
          label: APPEARANCE_FIELD_LABELS[f.field],
          pair: f.pair,
          ratio: Math.floor(f.ratio * 100) / 100,
          minimum: f.minimum,
        })),
      );
    }

    const row = await withUserContext(prisma, userId, async (tx) => {
      const role = await requireActorRole(tx, workspaceId, userId);
      if (!canManageMembers(role)) {
        throw new HttpError(
          "FORBIDDEN",
          "Apenas proprietários e administradores mudam a aparência",
        );
      }
      return tx.workspaceAppearance.upsert({
        where: { organizationId: workspaceId },
        create: { organizationId: workspaceId, ...colors, updatedBy: userId },
        update: { ...colors, updatedBy: userId },
        select: APPEARANCE_SELECT,
      });
    });
    res.json(toAppearance(row));
  });

  return router;
}

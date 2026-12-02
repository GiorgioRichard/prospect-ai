/**
 * Tipo de trabalho prospectado no lead (E18). O sistema sugere (radar ou perfis comerciais),
 * a pessoa marca, troca ou remove; cada linha guarda origem e autoria e o histórico registra a mudança.
 */
import { Router } from "express";
import { z } from "zod";
import { setLeadWorkTypesBodySchema, type LeadWorkType, type LeadWorkTypes } from "@prospect-ai/contracts";
import { withUserContext, type PrismaClient, type TenantTx } from "@prospect-ai/db";
import {
  canWrite,
  planWorkTypeChange,
  sameWorkTypes,
  sortWorkTypes,
  suggestWorkTypes,
  type NicheCode,
  type ServiceCode,
  type SuggestionProfile,
  type WorkTypeOrigin,
  type WorkTypeSuggestion,
} from "@prospect-ai/domain";
import { getUserId } from "./auth.js";
import { HttpError } from "./http-error.js";
import { requireActorRole } from "./tenant.js";
import { parseInput } from "./validation.js";

const leadParamsSchema = z.object({ workspaceId: z.uuid(), leadId: z.uuid() });

export const WORK_TYPE_SELECT = { workType: true, origin: true, setBy: true, createdAt: true } as const;

export interface WorkTypeRow {
  workType: string;
  origin: string;
  setBy: string;
  createdAt: Date;
}

/** Linhas gravadas → contrato, na ordem do catálogo. */
export function toWorkTypes(rows: readonly WorkTypeRow[]): LeadWorkType[] {
  const byCode = new Map(rows.map((r) => [r.workType as ServiceCode, r]));
  return sortWorkTypes([...byCode.keys()]).map((code) => {
    const row = byCode.get(code) as WorkTypeRow;
    return { workType: code, origin: row.origin as WorkTypeOrigin, setBy: row.setBy, createdAt: row.createdAt.toISOString() };
  });
}

export interface SuggestionTarget {
  readonly id: string;
  readonly niche: string | null;
  readonly municipalityId: number | null;
}

/**
 * Sugestões de um lote de leads com 2 consultas (radar mais recente por lead e perfis do workspace),
 * para listagens e pipeline não fazerem uma consulta por lead.
 */
export async function suggestionsFor(
  tx: TenantTx,
  workspaceId: string,
  leads: readonly SuggestionTarget[],
): Promise<Map<string, WorkTypeSuggestion>> {
  const result = new Map<string, WorkTypeSuggestion>();
  if (leads.length === 0) return result;
  const ids = leads.map((l) => l.id);
  const radar = await tx.$queryRaw<{ leadId: string; service: string }[]>`
    SELECT DISTINCT ON (i."leadId") i."leadId", i."service"
      FROM "RadarItem" i JOIN "RadarRun" r ON r."id" = i."runId"
     WHERE i."organizationId" = ${workspaceId}::uuid AND i."leadId" = ANY (${ids}::uuid[])
     ORDER BY i."leadId", r."weekStart" DESC, r."createdAt" DESC`;
  const radarOf = new Map(radar.map((r) => [r.leadId, r.service as ServiceCode]));
  const needProfiles = leads.some((l) => !radarOf.has(l.id) && l.niche !== null);
  const profiles: SuggestionProfile[] = needProfiles
    ? (
        await tx.commercialProfile.findMany({
          where: { organizationId: workspaceId },
          select: { services: true, niches: true, regions: { select: { municipalityId: true } } },
        })
      ).map((p) => ({
        services: p.services as ServiceCode[],
        niches: p.niches as NicheCode[],
        municipalityIds: p.regions.map((r) => r.municipalityId),
      }))
    : [];
  for (const lead of leads) {
    result.set(
      lead.id,
      suggestWorkTypes({ niche: lead.niche as NicheCode | null, municipalityId: lead.municipalityId }, radarOf.get(lead.id) ?? null, profiles),
    );
  }
  return result;
}

/** Sugestão só aparece nas listagens enquanto não há tipo marcado. */
export async function pendingSuggestions(
  tx: TenantTx,
  workspaceId: string,
  leads: readonly (SuggestionTarget & { readonly workTypeCount: number })[],
): Promise<Map<string, ServiceCode[]>> {
  const pending = leads.filter((l) => l.workTypeCount === 0);
  const suggestions = await suggestionsFor(tx, workspaceId, pending);
  return new Map([...suggestions].map(([id, s]) => [id, [...s.workTypes]]));
}

async function loadLead(tx: TenantTx, workspaceId: string, leadId: string) {
  return tx.lead.findFirst({
    where: { id: leadId, organizationId: workspaceId },
    select: { id: true, niche: true, municipalityId: true, workTypes: { select: WORK_TYPE_SELECT } },
  });
}

export function createWorkTypesRouter(prisma: PrismaClient): Router {
  const router = Router({ mergeParams: true });

  router.get("/leads/:leadId/work-types", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, leadId } = parseInput(leadParamsSchema, req.params);
    const data = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      const lead = await loadLead(tx, workspaceId, leadId);
      if (!lead) return null;
      const suggestion = (await suggestionsFor(tx, workspaceId, [lead])).get(lead.id) as WorkTypeSuggestion;
      return { lead, suggestion };
    });
    if (!data) throw new HttpError("NOT_FOUND", "Lead não encontrado");
    const body: LeadWorkTypes = {
      items: toWorkTypes(data.lead.workTypes),
      suggestion: { workTypes: [...data.suggestion.workTypes], basis: data.suggestion.basis },
    };
    res.json(body);
  });

  /** Substitui o conjunto (VIEWER não altera). 409 se o conjunto atual não for o que a pessoa viu. */
  router.put("/leads/:leadId/work-types", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, leadId } = parseInput(leadParamsSchema, req.params);
    const body = parseInput(setLeadWorkTypesBodySchema, req.body);

    const data = await withUserContext(prisma, userId, async (tx) => {
      const role = await requireActorRole(tx, workspaceId, userId);
      if (!canWrite(role)) throw new HttpError("FORBIDDEN", "Leitores não podem alterar o tipo de trabalho");
      // Trava o lead: duas gravações simultâneas não se intercalam.
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "Lead" WHERE "id" = ${leadId}::uuid AND "organizationId" = ${workspaceId}::uuid FOR UPDATE`;
      if (locked.length === 0) throw new HttpError("NOT_FOUND", "Lead não encontrado");
      const lead = await loadLead(tx, workspaceId, leadId);
      if (!lead) throw new HttpError("NOT_FOUND", "Lead não encontrado");

      const current = lead.workTypes.map((w) => ({ workType: w.workType as ServiceCode, origin: w.origin as WorkTypeOrigin, setBy: w.setBy }));
      const currentCodes = current.map((c) => c.workType);
      if (!sameWorkTypes(currentCodes, body.expected)) {
        throw new HttpError("CONFLICT", "Os tipos de trabalho deste lead foram alterados por outra pessoa; recarregue para ver os atuais");
      }
      const suggestion = (await suggestionsFor(tx, workspaceId, [lead])).get(lead.id) as WorkTypeSuggestion;
      const plan = planWorkTypeChange(current, body.workTypes, body.acceptSuggestion ? suggestion.workTypes : []);

      if (plan.remove.length > 0 || plan.add.length > 0) {
        if (plan.remove.length > 0) {
          await tx.leadWorkType.deleteMany({ where: { organizationId: workspaceId, leadId, workType: { in: plan.remove } } });
        }
        if (plan.add.length > 0) {
          await tx.leadWorkType.createMany({
            data: plan.add.map((a) => ({ organizationId: workspaceId, leadId, workType: a.workType, origin: a.origin, setBy: userId })),
          });
        }
        await tx.leadEvent.create({
          data: {
            organizationId: workspaceId,
            leadId,
            actorId: userId,
            type: "WORK_TYPES_CHANGED",
            payload: {
              from: sortWorkTypes(currentCodes),
              to: sortWorkTypes(body.workTypes),
              acceptedSuggestion: plan.add.some((a) => a.origin === "SUGGESTED"),
            },
          },
        });
      }
      const rows = await tx.leadWorkType.findMany({ where: { organizationId: workspaceId, leadId }, select: WORK_TYPE_SELECT });
      return { rows, suggestion };
    });

    const response: LeadWorkTypes = {
      items: toWorkTypes(data.rows),
      suggestion: { workTypes: [...data.suggestion.workTypes], basis: data.suggestion.basis },
    };
    res.json(response);
  });

  return router;
}

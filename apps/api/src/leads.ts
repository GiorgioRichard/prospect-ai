import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import {
  createLeadBodySchema,
  leadListQuerySchema,
  type Lead,
  type LeadDetail,
  type Page,
} from "@prospect-ai/contracts";
import { withUserContext, type PrismaClient } from "@prospect-ai/db";
import {
  canWrite,
  normalizeBrazilianPhone,
  normalizeCompanyName,
  normalizeEmail,
  normalizeWebsite,
  type NicheCode,
  type PipelineStage,
  type ServiceCode,
} from "@prospect-ai/domain";
import { getUserId } from "./auth.js";
import { EVIDENCE_SELECT, toEvidence } from "./evidences.js";
import { HttpError } from "./http-error.js";
import { decodeCursor, toPage } from "./pagination.js";
import { requireActorRole } from "./tenant.js";
import { parseInput } from "./validation.js";
import { WORK_TYPE_SELECT, pendingSuggestions, toWorkTypes, type WorkTypeRow } from "./work-types.js";

const workspaceParamsSchema = z.object({ workspaceId: z.uuid() });
const leadParamsSchema = z.object({ workspaceId: z.uuid(), leadId: z.uuid() });

export const LEAD_SELECT = {
  id: true,
  name: true,
  stage: true,
  version: true,
  niche: true,
  website: true,
  domain: true,
  phone: true,
  email: true,
  street: true,
  houseNumber: true,
  district: true,
  postcode: true,
  latitude: true,
  longitude: true,
  createdAt: true,
  updatedAt: true,
  municipality: { select: { id: true, name: true, uf: true } },
  sources: {
    select: { provider: true, externalId: true, license: true, observedAt: true },
    orderBy: { observedAt: "asc" },
  },
  workTypes: { select: WORK_TYPE_SELECT },
} as const;

interface LeadRow {
  id: string;
  name: string;
  stage: string;
  version: number;
  niche: string | null;
  website: string | null;
  domain: string | null;
  phone: string | null;
  email: string | null;
  street: string | null;
  houseNumber: string | null;
  district: string | null;
  postcode: string | null;
  latitude: number | null;
  longitude: number | null;
  createdAt: Date;
  updatedAt: Date;
  municipality: { id: number; name: string; uf: string } | null;
  sources: { provider: string; externalId: string; license: string | null; observedAt: Date }[];
  workTypes: WorkTypeRow[];
}

/** `suggested`: sugestão de tipo de trabalho (só calculada em listagens, detalhe e criação). */
export function toLead(row: LeadRow, suggested: readonly ServiceCode[] = []): Lead {
  return {
    ...row,
    workTypes: toWorkTypes(row.workTypes),
    suggestedWorkTypes: row.workTypes.length > 0 ? [] : [...suggested],
    stage: row.stage as PipelineStage,
    niche: row.niche as NicheCode | null,
    municipality: row.municipality ? { ...row.municipality, uf: row.municipality.uf.trim() } : null,
    sources: row.sources.map((s) => ({ ...s, observedAt: s.observedAt.toISOString() })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const suggestionTarget = (row: LeadRow) => ({
  id: row.id,
  niche: row.niche,
  municipalityId: row.municipality?.id ?? null,
  workTypeCount: row.workTypes.length,
});

export function createLeadsRouter(prisma: PrismaClient): Router {
  const router = Router({ mergeParams: true });

  router.get("/leads", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const query = parseInput(leadListQuerySchema, req.query);
    const after = decodeCursor(query.cursor);
    const term = query.q ? normalizeCompanyName(query.q) : undefined;

    const { rows, suggested } = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      const found = await tx.lead.findMany({
        where: {
          organizationId: workspaceId,
          ...(query.stage ? { stage: query.stage } : {}),
          ...(query.municipalityId ? { municipalityId: query.municipalityId } : {}),
          ...(query.niche ? { niche: query.niche } : {}),
          ...(query.workType ? { workTypes: { some: { workType: query.workType } } } : {}),
          ...(term ? { nameNormalized: { contains: term } } : {}),
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: query.limit + 1,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
        select: LEAD_SELECT,
      });
      return { rows: found, suggested: await pendingSuggestions(tx, workspaceId, found.slice(0, query.limit).map(suggestionTarget)) };
    });

    const page = toPage(rows, query.limit, (row) => row.id);
    const body: Page<Lead> = { items: page.items.map((row) => toLead(row, suggested.get(row.id))), nextCursor: page.nextCursor };
    res.json(body);
  });

  /** Detalhe do lead com a evidência mais recente de cada sinal. */
  router.get("/leads/:leadId", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId, leadId } = parseInput(leadParamsSchema, req.params);

    const data = await withUserContext(prisma, userId, async (tx) => {
      await requireActorRole(tx, workspaceId, userId);
      const lead = await tx.lead.findFirst({ where: { id: leadId, organizationId: workspaceId }, select: LEAD_SELECT });
      if (!lead) return null;
      const evidences = await tx.evidence.findMany({
        where: { organizationId: workspaceId, leadId },
        orderBy: [{ observedAt: "desc" }, { id: "desc" }],
        take: 500,
        select: EVIDENCE_SELECT,
      });
      const suggested = await pendingSuggestions(tx, workspaceId, [suggestionTarget(lead)]);
      return { lead, evidences, suggested: suggested.get(lead.id) };
    });
    if (!data) throw new HttpError("NOT_FOUND", "Lead não encontrado");

    const now = new Date();
    const latest = new Map<string, (typeof data.evidences)[number]>();
    for (const evidence of data.evidences) if (!latest.has(evidence.signalCode)) latest.set(evidence.signalCode, evidence);
    const body: LeadDetail = {
      ...toLead(data.lead, data.suggested),
      lastAuditAt: data.evidences[0]?.observedAt.toISOString() ?? null,
      evidences: [...latest.values()].map((e) => toEvidence(e, now)),
    };
    res.json(body);
  });

  router.post("/leads", async (req, res) => {
    const userId = getUserId(res);
    const { workspaceId } = parseInput(workspaceParamsSchema, req.params);
    const input = parseInput(createLeadBodySchema, req.body);
    const site = input.website ? normalizeWebsite(input.website) : null;
    const phone = input.phone ? normalizeBrazilianPhone(input.phone) : null;
    const email = input.email ? normalizeEmail(input.email) : null;
    const invalid = [
      input.website && !site ? "website" : null,
      input.phone && !phone ? "phone" : null,
      input.email && !email ? "email" : null,
    ].filter((v): v is string => v !== null);
    if (invalid.length > 0) {
      throw new HttpError("INVALID_INPUT", "Há campos inválidos", invalid.map((path) => ({ path })));
    }

    const row = await withUserContext(prisma, userId, async (tx) => {
      const role = await requireActorRole(tx, workspaceId, userId);
      if (!canWrite(role)) throw new HttpError("FORBIDDEN", "Leitores não podem criar leads");
      if (input.municipalityId && (await tx.municipality.count({ where: { id: input.municipalityId } })) === 0) {
        throw new HttpError("INVALID_INPUT", "Cidade inválida", [{ path: "municipalityId" }]);
      }
      const created = await tx.lead.create({
        data: {
          organizationId: workspaceId,
          name: input.name,
          nameNormalized: normalizeCompanyName(input.name) || input.name.toLowerCase(),
          niche: input.niche ?? null,
          municipalityId: input.municipalityId ?? null,
          website: site?.website ?? null,
          domain: site?.domain ?? null,
          phone,
          email,
          sources: { create: { provider: "MANUAL", externalId: randomUUID(), license: null } },
        },
        select: LEAD_SELECT,
      });
      const suggested = await pendingSuggestions(tx, workspaceId, [suggestionTarget(created)]);
      return toLead(created, suggested.get(created.id));
    });
    res.status(201).json(row);
  });

  return router;
}

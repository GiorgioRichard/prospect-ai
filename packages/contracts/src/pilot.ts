import { GATE_STATUSES, PILOT_DECISIONS, PILOT_GATES } from "@prospect-ai/domain";
import { z } from "zod";
import { uniqueArray } from "./arrays.js";
import { municipalityIdSchema, municipalitySchema, nicheCodeSchema } from "./profiles.js";

const isoDate = z.iso.date();

export const pilotPlanBodySchema = z
  .strictObject({
    name: z.string().trim().min(1).max(100),
    segments: uniqueArray(nicheCodeSchema, "segmentos").pipe(z.array(nicheCodeSchema).max(10)),
    municipalityIds: uniqueArray(municipalityIdSchema, "cidades").pipe(z.array(municipalityIdSchema).max(100)),
    startDate: isoDate,
    endDate: isoDate,
    targetCompanies: z.number().int().min(1).max(100000).default(300),
    precisionTarget: z.number().gt(0).max(1).default(0.9),
    sampleTarget: z.number().int().min(1).max(100000).default(100),
  })
  .refine((b) => b.endDate >= b.startDate, { message: "O fim deve ser depois do início", path: ["endDate"] });
export type PilotPlanBody = z.infer<typeof pilotPlanBodySchema>;

export const updatePilotPlanBodySchema = z
  .strictObject({
    expectedVersion: z.number().int().min(0),
    name: z.string().trim().min(1).max(100).optional(),
    segments: uniqueArray(nicheCodeSchema, "segmentos").pipe(z.array(nicheCodeSchema).max(10)).optional(),
    municipalityIds: uniqueArray(municipalityIdSchema, "cidades").pipe(z.array(municipalityIdSchema).max(100)).optional(),
    startDate: isoDate.optional(),
    endDate: isoDate.optional(),
    targetCompanies: z.number().int().min(1).max(100000).optional(),
    precisionTarget: z.number().gt(0).max(1).optional(),
    sampleTarget: z.number().int().min(1).max(100000).optional(),
  });
export type UpdatePilotPlanBody = z.infer<typeof updatePilotPlanBodySchema>;

export const pilotCostBodySchema = z
  .strictObject({
    description: z.string().trim().min(1).max(200),
    incurredOn: isoDate,
    /** Ou horas × valor/hora, ou valor direto (centavos de BRL). */
    hours: z.number().min(0).max(10000).optional(),
    hourlyRateCents: z.number().int().min(0).max(10_000_000).optional(),
    amountCents: z.number().int().min(0).max(1_000_000_000).optional(),
  })
  .refine((b) => (b.hours !== undefined && b.hourlyRateCents !== undefined) !== (b.amountCents !== undefined), {
    message: "Informe horas e valor/hora, ou o valor direto",
  });
export type PilotCostBody = z.infer<typeof pilotCostBodySchema>;

export const pilotGateBodySchema = z.strictObject({
  status: z.enum(GATE_STATUSES),
  note: z.string().trim().min(1).max(1000),
});

export const pilotDecisionBodySchema = z.strictObject({
  decision: z.enum(PILOT_DECISIONS),
  justification: z.string().trim().min(10).max(2000),
});

export const pilotCostSchema = z.object({
  id: z.uuid(),
  description: z.string(),
  incurredOn: isoDate,
  hours: z.number().nullable(),
  hourlyRateCents: z.number().int().nullable(),
  amountCents: z.number().int(),
  createdAt: z.iso.datetime(),
});
export type PilotCost = z.infer<typeof pilotCostSchema>;

export const pilotGateSchema = z.object({
  gate: z.enum(PILOT_GATES),
  automatic: z.boolean(),
  status: z.enum(GATE_STATUSES),
  note: z.string().nullable(),
  checkedBy: z.uuid().nullable(),
  checkedAt: z.iso.datetime().nullable(),
});
export type PilotGateView = z.infer<typeof pilotGateSchema>;

const ratioSchema = z.number().min(0).max(1).nullable();

export const pilotMetricsSchema = z.object({
  companies: z.object({
    total: z.number().int(),
    target: z.number().int(),
    bySegment: z.record(z.string(), z.number().int()),
    bySource: z.record(z.string(), z.number().int()),
  }),
  coverage: z.array(
    z.object({
      segment: z.string(),
      total: z.number().int(),
      website: ratioSchema,
      phone: ratioSchema,
      email: ratioSchema,
      address: ratioSchema,
    }),
  ),
  precision: z.object({
    approved: z.number().int(),
    rejected: z.number().int(),
    value: ratioSchema,
    target: z.number(),
    sample: z.number().int(),
    sampleTarget: z.number().int(),
  }),
  timeToDiagnosticHours: z.object({ count: z.number().int(), median: z.number().nullable(), p90: z.number().nullable() }),
  funnel: z.object({
    companies: z.number().int(),
    contacted: z.number().int(),
    replied: z.number().int(),
    interested: z.number().int(),
    won: z.number().int(),
    lost: z.number().int(),
  }),
  responseRate: ratioSchema,
  lostReasons: z.record(z.string(), z.number().int()),
  cost: z.object({ totalCents: z.number().int(), opportunities: z.number().int(), perOpportunityCents: z.number().int().nullable() }),
  journey: z.object({ audited: z.boolean(), diagnosticShared: z.boolean(), messageSent: z.boolean(), suppressionTested: z.boolean() }),
});
export type PilotMetricsView = z.infer<typeof pilotMetricsSchema>;

export const pilotDecisionSchema = z.object({
  id: z.uuid(),
  decision: z.enum(PILOT_DECISIONS),
  justification: z.string(),
  metrics: pilotMetricsSchema,
  gates: z.array(pilotGateSchema),
  decidedBy: z.uuid(),
  decidedAt: z.iso.datetime(),
});
export type PilotDecisionView = z.infer<typeof pilotDecisionSchema>;

export const pilotPlanSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  segments: z.array(nicheCodeSchema),
  municipalities: z.array(municipalitySchema),
  startDate: isoDate,
  endDate: isoDate,
  targetCompanies: z.number().int(),
  precisionTarget: z.number(),
  sampleTarget: z.number().int(),
  status: z.enum(["ACTIVE", "CLOSED"]),
  version: z.number().int(),
  createdAt: z.iso.datetime(),
});
export type PilotPlan = z.infer<typeof pilotPlanSchema>;

/** GET /pilot: plano ativo (ou o último encerrado) com métricas, custos, gates e decisão. */
export const pilotOverviewSchema = z.object({
  plan: pilotPlanSchema.nullable(),
  metrics: pilotMetricsSchema.nullable(),
  costs: z.array(pilotCostSchema),
  gates: z.array(pilotGateSchema),
  decision: pilotDecisionSchema.nullable(),
});
export type PilotOverview = z.infer<typeof pilotOverviewSchema>;

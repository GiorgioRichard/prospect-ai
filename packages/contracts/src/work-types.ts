import { WORK_TYPE_MAX, WORK_TYPE_ORIGINS } from "@prospect-ai/domain";
import { z } from "zod";
import { serviceCodeSchema } from "./profiles.js";

/** Tipo de trabalho do lead (E18): um código do catálogo de serviços (services-v2). */
export const workTypeSchema = serviceCodeSchema;
export const workTypeOriginSchema = z.enum(WORK_TYPE_ORIGINS);

export const leadWorkTypeSchema = z.object({
  workType: workTypeSchema,
  /** SUGGESTED = a pessoa aceitou a sugestão do sistema; MANUAL = marcou à mão. */
  origin: workTypeOriginSchema,
  /** Quem marcou. */
  setBy: z.uuid(),
  createdAt: z.iso.datetime(),
});
export type LeadWorkType = z.infer<typeof leadWorkTypeSchema>;

export const workTypeSuggestionSchema = z.object({
  workTypes: z.array(workTypeSchema),
  /** RADAR = melhor serviço do item mais recente no radar; PROFILE = perfis comerciais do mesmo nicho/cidade. */
  basis: z.enum(["RADAR", "PROFILE"]).nullable(),
});
export type WorkTypeSuggestionView = z.infer<typeof workTypeSuggestionSchema>;

/** GET /leads/:id/work-types */
export const leadWorkTypesSchema = z.object({
  items: z.array(leadWorkTypeSchema),
  suggestion: workTypeSuggestionSchema,
});
export type LeadWorkTypes = z.infer<typeof leadWorkTypesSchema>;

const workTypeList = z
  .array(workTypeSchema)
  .max(WORK_TYPE_MAX, `Marque no máximo ${WORK_TYPE_MAX} tipos de trabalho`)
  .refine((values) => new Set(values).size === values.length, "Há tipos de trabalho repetidos");

/**
 * PUT /leads/:id/work-types: substitui o conjunto. `expected` é o conjunto que a pessoa viu
 * (409 se outra pessoa mudou antes). `acceptSuggestion` marca como SUGGESTED os tipos novos que
 * estão na sugestão atual; os demais ficam MANUAL.
 */
export const setLeadWorkTypesBodySchema = z.strictObject({
  workTypes: workTypeList,
  expected: z.array(workTypeSchema).max(20),
  acceptSuggestion: z.boolean().default(false),
});
export type SetLeadWorkTypesBody = z.infer<typeof setLeadWorkTypesBodySchema>;

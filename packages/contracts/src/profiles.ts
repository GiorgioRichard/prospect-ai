import { NICHE_CODES, SERVICE_CODES } from "@prospect-ai/domain";
import { z } from "zod";
import { uniqueArray } from "./arrays.js";

export const serviceCodeSchema = z.enum(SERVICE_CODES);
export const nicheCodeSchema = z.enum(NICHE_CODES);

export const municipalityIdSchema = z.number().int().min(1000000).max(9999999);


export const municipalitySchema = z.object({
  id: municipalityIdSchema,
  name: z.string(),
  uf: z.string().length(2),
});
export type Municipality = z.infer<typeof municipalitySchema>;

export const commercialProfileSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  services: z.array(serviceCodeSchema),
  niches: z.array(nicheCodeSchema),
  regions: z.array(municipalitySchema),
  version: z.number().int().min(0),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type CommercialProfile = z.infer<typeof commercialProfileSchema>;

const profileFields = {
  name: z.string().trim().min(1).max(100),
  services: uniqueArray(serviceCodeSchema, "serviços"),
  niches: uniqueArray(nicheCodeSchema, "nichos"),
  municipalityIds: uniqueArray(municipalityIdSchema, "cidades"),
};

export const createProfileBodySchema = z.strictObject(profileFields);
export type CreateProfileBody = z.infer<typeof createProfileBodySchema>;

export const updateProfileBodySchema = z
  .strictObject({
    expectedVersion: z.number().int().min(0),
    name: profileFields.name.optional(),
    services: profileFields.services.optional(),
    niches: profileFields.niches.optional(),
    municipalityIds: profileFields.municipalityIds.optional(),
  })
  .refine(
    (body) => [body.name, body.services, body.niches, body.municipalityIds].some((v) => v !== undefined),
    "Informe ao menos um campo para alterar",
  );
export type UpdateProfileBody = z.infer<typeof updateProfileBodySchema>;

export const municipalitySearchQuerySchema = z.object({
  query: z.string().trim().min(2).max(60),
  uf: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});
export type MunicipalitySearchQuery = z.infer<typeof municipalitySearchQuerySchema>;

export const municipalityListSchema = z.object({ items: z.array(municipalitySchema) });

/** `ids=3509502,3550308` (até 100 códigos IBGE). */
export const municipalityLookupQuerySchema = z.object({
  ids: z
    .string()
    .max(1000)
    .transform((value) => [...new Set(value.split(",").map((v) => Number(v.trim())))])
    .pipe(z.array(municipalityIdSchema).min(1).max(100)),
});

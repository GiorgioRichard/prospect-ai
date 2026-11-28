import {
  normalizeBrazilianPhone,
  normalizeCnpj,
  normalizeCompanyName,
  normalizeEmail,
  normalizeWebsite,
  type NicheCode,
} from "@prospect-ai/domain";
import { z } from "zod";

export const OSM_PROVIDER = "OSM";
export const OSM_LICENSE = "ODbL-1.0";

export const overpassElementSchema = z.object({
  type: z.enum(["node", "way", "relation"]),
  id: z.number().int().positive(),
  lat: z.number().optional(),
  lon: z.number().optional(),
  center: z.object({ lat: z.number(), lon: z.number() }).optional(),
  tags: z.record(z.string(), z.string()).optional(),
});
export type OverpassElement = z.infer<typeof overpassElementSchema>;

export const overpassResponseSchema = z.object({
  elements: z.array(overpassElementSchema),
  remark: z.string().optional(),
});

/** Empresa encontrada numa fonte, já normalizada, pronta para deduplicação. */
export interface BusinessCandidate {
  readonly provider: string;
  readonly externalId: string;
  readonly license: string | null;
  readonly name: string;
  readonly nameNormalized: string;
  readonly niche: NicheCode | null;
  readonly municipalityId: number | null;
  readonly website: string | null;
  readonly domain: string | null;
  readonly phone: string | null;
  readonly email: string | null;
  readonly street: string | null;
  readonly houseNumber: string | null;
  readonly district: string | null;
  readonly postcode: string | null;
  readonly latitude: number | null;
  readonly longitude: number | null;
  readonly cnpj: string | null;
  /** Tags de origem permitidas (lista fechada, sem campos que possam identificar pessoas). */
  readonly attributes: Readonly<Record<string, string>>;
}

/**
 * Tags guardadas como proveniência. Ficam de fora, por minimização (LGPD),
 * campos como `operator`, `contact:mobile` e nomes de pessoas.
 */
const ALLOWED_TAGS = new Set([
  "name",
  "brand",
  "amenity",
  "shop",
  "office",
  "healthcare",
  "leisure",
  "tourism",
  "craft",
  "website",
  "contact:website",
  "phone",
  "contact:phone",
  "email",
  "contact:email",
  "addr:street",
  "addr:housenumber",
  "addr:suburb",
  "addr:postcode",
  "addr:city",
  "opening_hours",
  "ref:vatin",
]);

const MAX_TEXT = 200;
const text = (value: string | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed.slice(0, MAX_TEXT) : null;
};

export function toBusinessCandidate(
  element: OverpassElement,
  niche: NicheCode,
  municipalityId: number,
): BusinessCandidate | null {
  const tags = element.tags ?? {};
  const name = text(tags["name"]);
  if (!name) return null;
  const nameNormalized = normalizeCompanyName(name);
  if (!nameNormalized) return null;

  const site = normalizeWebsite(tags["website"] ?? tags["contact:website"]);
  const latitude = element.lat ?? element.center?.lat ?? null;
  const longitude = element.lon ?? element.center?.lon ?? null;
  const attributes: Record<string, string> = {};
  for (const [key, value] of Object.entries(tags)) {
    if (ALLOWED_TAGS.has(key)) attributes[key] = value.slice(0, MAX_TEXT);
  }

  return {
    provider: OSM_PROVIDER,
    externalId: `${element.type}/${element.id}`,
    license: OSM_LICENSE,
    name,
    nameNormalized,
    niche,
    municipalityId,
    website: site?.website ?? null,
    domain: site?.domain ?? null,
    phone: normalizeBrazilianPhone(tags["phone"] ?? tags["contact:phone"]),
    email: normalizeEmail(tags["email"] ?? tags["contact:email"]),
    street: text(tags["addr:street"]),
    houseNumber: text(tags["addr:housenumber"]),
    district: text(tags["addr:suburb"]),
    postcode: text(tags["addr:postcode"]),
    latitude,
    longitude,
    cnpj: normalizeCnpj(tags["ref:vatin"]),
    attributes,
  };
}

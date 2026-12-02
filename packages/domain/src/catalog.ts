/**
 * Catálogos do perfil comercial (docs/PRD.md, SRS RF02). Versionados: mudanças geram nova versão.
 * services-v2 (E18): inclui PRINT (impresso) e OTHER (outro), também usados como tipo de trabalho do lead.
 * O mapeamento de nichos para tags do OpenStreetMap é proposta inicial; a cobertura real
 * será medida no E04 (busca OSM) antes de ser considerada validada.
 */
export const SERVICE_CATALOG_VERSION = "services-v2";
export const NICHE_CATALOG_VERSION = "niches-v1";

export const SERVICE_CODES = [
  "WEBSITE",
  "LANDING_PAGE",
  "ECOMMERCE",
  "SEO",
  "BRANDING",
  "SOCIAL_MEDIA",
  "PAID_TRAFFIC",
  "SYSTEMS",
  "MOBILE_APP",
  "PRINT",
  "OTHER",
] as const;
export type ServiceCode = (typeof SERVICE_CODES)[number];

export const SERVICE_LABELS: Readonly<Record<ServiceCode, string>> = {
  WEBSITE: "Site institucional",
  LANDING_PAGE: "Landing page",
  ECOMMERCE: "Loja virtual",
  SEO: "SEO",
  BRANDING: "Identidade visual / branding",
  SOCIAL_MEDIA: "Gestão de redes sociais",
  PAID_TRAFFIC: "Tráfego pago",
  SYSTEMS: "Sistemas e automação",
  MOBILE_APP: "Aplicativo",
  PRINT: "Impresso",
  OTHER: "Outro",
};

export interface OsmTag {
  readonly key: string;
  readonly value: string;
}

export const NICHE_CODES = [
  "RESTAURANTS_BARS",
  "CAFES_BAKERIES",
  "MEDICAL_CLINICS",
  "DENTISTRY",
  "BEAUTY",
  "GYMS",
  "LAW",
  "ACCOUNTING",
  "REAL_ESTATE",
  "AUTO_REPAIR",
  "PETS",
  "LODGING",
  "EDUCATION",
  "CLOTHING",
  "CONSTRUCTION",
] as const;
export type NicheCode = (typeof NICHE_CODES)[number];

const tag = (key: string, value: string): OsmTag => ({ key, value });

export const NICHES: Readonly<Record<NicheCode, { readonly label: string; readonly osmTags: readonly OsmTag[] }>> = {
  RESTAURANTS_BARS: {
    label: "Restaurantes e bares",
    osmTags: [tag("amenity", "restaurant"), tag("amenity", "bar"), tag("amenity", "pub"), tag("amenity", "fast_food")],
  },
  CAFES_BAKERIES: {
    label: "Cafeterias e padarias",
    osmTags: [tag("amenity", "cafe"), tag("shop", "bakery"), tag("shop", "pastry")],
  },
  MEDICAL_CLINICS: {
    label: "Clínicas médicas",
    osmTags: [tag("amenity", "clinic"), tag("amenity", "doctors"), tag("healthcare", "clinic"), tag("healthcare", "doctor")],
  },
  DENTISTRY: { label: "Odontologia", osmTags: [tag("amenity", "dentist"), tag("healthcare", "dentist")] },
  BEAUTY: {
    label: "Estética e beleza",
    osmTags: [tag("shop", "beauty"), tag("shop", "hairdresser"), tag("shop", "massage")],
  },
  GYMS: { label: "Academias", osmTags: [tag("leisure", "fitness_centre"), tag("leisure", "sports_centre")] },
  LAW: { label: "Advocacia", osmTags: [tag("office", "lawyer")] },
  ACCOUNTING: { label: "Contabilidade", osmTags: [tag("office", "accountant"), tag("office", "tax_advisor")] },
  REAL_ESTATE: { label: "Imobiliárias", osmTags: [tag("office", "estate_agent"), tag("shop", "estate_agent")] },
  AUTO_REPAIR: { label: "Oficinas mecânicas", osmTags: [tag("shop", "car_repair"), tag("shop", "tyres")] },
  PETS: {
    label: "Pet shops e veterinárias",
    osmTags: [tag("shop", "pet"), tag("shop", "pet_grooming"), tag("amenity", "veterinary")],
  },
  LODGING: {
    label: "Hotéis e pousadas",
    osmTags: [tag("tourism", "hotel"), tag("tourism", "guest_house"), tag("tourism", "hostel"), tag("tourism", "motel")],
  },
  EDUCATION: {
    label: "Escolas e cursos",
    osmTags: [
      tag("amenity", "language_school"),
      tag("amenity", "driving_school"),
      tag("amenity", "music_school"),
      tag("amenity", "prep_school"),
      tag("amenity", "training"),
    ],
  },
  CLOTHING: { label: "Lojas de roupa e calçados", osmTags: [tag("shop", "clothes"), tag("shop", "shoes"), tag("shop", "boutique")] },
  CONSTRUCTION: {
    label: "Construção e materiais",
    osmTags: [tag("shop", "hardware"), tag("shop", "doityourself"), tag("craft", "builder")],
  },
};

export function canManageProfiles(role: "OWNER" | "ADMIN" | "MEMBER" | "VIEWER"): boolean {
  return role === "OWNER" || role === "ADMIN";
}

/** Normalização usada na busca de municípios (sem acento, minúsculas). */
export function normalizeSearchText(value: string): string {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim().replace(/\s+/g, " ");
}

/**
 * Tipo de trabalho prospectado em cada lead (E18). Usa os códigos do catálogo de serviços:
 * o sistema sugere (radar ou perfis comerciais) e a pessoa marca, troca ou remove.
 * Os grupos existem só para a iconografia (um ícone por grupo, sempre com rótulo).
 */
import { SERVICE_CODES, SERVICE_LABELS, type NicheCode, type ServiceCode } from "./catalog.js";

export const WORK_TYPE_MAX = 5;
/** Quantos tipos a sugestão por perfil comercial propõe no máximo. */
export const WORK_TYPE_SUGGESTION_MAX = 3;

export const WORK_TYPE_ORIGINS = ["SUGGESTED", "MANUAL"] as const;
export type WorkTypeOrigin = (typeof WORK_TYPE_ORIGINS)[number];

export const WORK_TYPE_ORIGIN_LABELS: Readonly<Record<WorkTypeOrigin, string>> = {
  SUGGESTED: "Sugestão aceita",
  MANUAL: "Escolha manual",
};

export const WORK_TYPE_GROUPS = ["SITE", "SOCIAL", "ONLINE_ADS", "BRANDING", "PRINT", "SOFTWARE", "OTHER"] as const;
export type WorkTypeGroup = (typeof WORK_TYPE_GROUPS)[number];

export const WORK_TYPE_GROUP_LABELS: Readonly<Record<WorkTypeGroup, string>> = {
  SITE: "Site",
  SOCIAL: "Redes sociais",
  ONLINE_ADS: "Divulgação online",
  BRANDING: "Identidade visual",
  PRINT: "Impresso",
  SOFTWARE: "Sistemas e apps",
  OTHER: "Outro",
};

export const WORK_TYPE_GROUP_OF: Readonly<Record<ServiceCode, WorkTypeGroup>> = {
  WEBSITE: "SITE",
  LANDING_PAGE: "SITE",
  ECOMMERCE: "SITE",
  SOCIAL_MEDIA: "SOCIAL",
  SEO: "ONLINE_ADS",
  PAID_TRAFFIC: "ONLINE_ADS",
  BRANDING: "BRANDING",
  PRINT: "PRINT",
  SYSTEMS: "SOFTWARE",
  MOBILE_APP: "SOFTWARE",
  OTHER: "OTHER",
};

/** Serviços de cada grupo, na ordem do catálogo. */
export function workTypesOfGroup(group: WorkTypeGroup): ServiceCode[] {
  return SERVICE_CODES.filter((code) => WORK_TYPE_GROUP_OF[code] === group);
}

/** Rótulo do tipo (o do catálogo). */
export function workTypeLabel(code: ServiceCode): string {
  return SERVICE_LABELS[code];
}

/** Ordena e remove repetidos, na ordem do catálogo. */
export function sortWorkTypes(codes: readonly ServiceCode[]): ServiceCode[] {
  const set = new Set(codes);
  return SERVICE_CODES.filter((code) => set.has(code));
}

export function sameWorkTypes(a: readonly ServiceCode[], b: readonly ServiceCode[]): boolean {
  const x = sortWorkTypes(a);
  const y = sortWorkTypes(b);
  return x.length === y.length && x.every((code, i) => code === y[i]);
}

export type WorkTypeSuggestionBasis = "RADAR" | "PROFILE";

export interface WorkTypeSuggestion {
  readonly workTypes: readonly ServiceCode[];
  readonly basis: WorkTypeSuggestionBasis | null;
}

export interface SuggestionProfile {
  readonly services: readonly ServiceCode[];
  readonly niches: readonly NicheCode[];
  readonly municipalityIds: readonly number[];
}

export interface SuggestionLead {
  readonly niche: NicheCode | null;
  readonly municipalityId: number | null;
}

/**
 * Sugestão de tipo de trabalho: o melhor serviço do item mais recente do lead no radar; sem radar,
 * os serviços dos perfis comerciais cujo nicho bate com o lead (e a cidade, se o perfil e o lead tiverem),
 * na ordem do catálogo, até WORK_TYPE_SUGGESTION_MAX. Sem base, não sugere nada (nunca inventa).
 */
export function suggestWorkTypes(
  lead: SuggestionLead,
  radarService: ServiceCode | null,
  profiles: readonly SuggestionProfile[],
): WorkTypeSuggestion {
  if (radarService) return { workTypes: [radarService], basis: "RADAR" };
  if (lead.niche === null) return { workTypes: [], basis: null };
  const matching = profiles.filter(
    (p) =>
      p.niches.includes(lead.niche as NicheCode) &&
      (lead.municipalityId === null || p.municipalityIds.length === 0 || p.municipalityIds.includes(lead.municipalityId)),
  );
  const services = sortWorkTypes(matching.flatMap((p) => p.services)).slice(0, WORK_TYPE_SUGGESTION_MAX);
  return services.length === 0 ? { workTypes: [], basis: null } : { workTypes: services, basis: "PROFILE" };
}

export interface CurrentWorkType {
  readonly workType: ServiceCode;
  readonly origin: WorkTypeOrigin;
  readonly setBy: string;
}

export interface WorkTypeChangePlan {
  readonly remove: ServiceCode[];
  readonly add: { workType: ServiceCode; origin: WorkTypeOrigin }[];
}

/**
 * O que muda ao gravar `next`: tipos mantidos preservam origem e autoria; tipos novos são
 * SUGGESTED quando a pessoa aceitou a sugestão e o tipo estava nela, senão MANUAL.
 */
export function planWorkTypeChange(
  current: readonly CurrentWorkType[],
  next: readonly ServiceCode[],
  acceptedSuggestion: readonly ServiceCode[],
): WorkTypeChangePlan {
  const wanted = new Set(next);
  const have = new Set(current.map((c) => c.workType));
  const suggested = new Set(acceptedSuggestion);
  return {
    remove: sortWorkTypes(current.filter((c) => !wanted.has(c.workType)).map((c) => c.workType)),
    add: sortWorkTypes(next.filter((code) => !have.has(code))).map((workType) => ({
      workType,
      origin: suggested.has(workType) ? "SUGGESTED" : "MANUAL",
    })),
  };
}

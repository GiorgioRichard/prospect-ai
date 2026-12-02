/**
 * Score v1 por serviço e radar semanal (docs/SCORING.md; SRS RF06/RF07).
 * Proposta ainda não calibrada: pesos e mapeamentos mudam só com nova versão.
 * Só evidências válidas (verificadas por pessoa e vigentes) entram; dado desconhecido não pontua.
 */
import type { ServiceCode, NicheCode } from "./catalog.js";
import { SCORE_METHODOLOGY_VERSION, computeServiceScore, type ScoreClass, type ScoreFactors } from "./scoring.js";
import { readSignal, type SignalCode } from "./signals.js";

export const RADAR_METHODOLOGY_VERSION = SCORE_METHODOLOGY_VERSION;
export const RADAR_MAX_ITEMS = 200;
export const RADAR_TIME_ZONE = "America/Sao_Paulo";

/** Sinais técnicos que indicam necessidade de cada serviço (só serviços com sinais auditáveis hoje). */
export const SERVICE_SIGNALS: Readonly<Record<ServiceCode, readonly SignalCode[]>> = {
  WEBSITE: ["SITE_REACHABLE", "HTTPS_VALID", "HTTP_TO_HTTPS_REDIRECT", "MOBILE_VIEWPORT", "SEO_TITLE"],
  LANDING_PAGE: ["SITE_REACHABLE", "HTTPS_VALID", "MOBILE_VIEWPORT", "SEO_TITLE", "SEO_META_DESCRIPTION"],
  SEO: ["SEO_TITLE", "SEO_META_DESCRIPTION", "SEO_CANONICAL", "SEO_NOINDEX", "SEO_ROBOTS_BLOCKS_ALL"],
  ECOMMERCE: [],
  BRANDING: [],
  SOCIAL_MEDIA: [],
  PAID_TRAFFIC: [],
  SYSTEMS: [],
  MOBILE_APP: [],
  PRINT: [],
  OTHER: [],
};

export type ConfidenceLevel = "HIGH" | "MEDIUM" | "LOW";

export function confidenceLevel(coverage: number): ConfidenceLevel {
  if (coverage >= 0.75) return "HIGH";
  if (coverage >= 0.5) return "MEDIUM";
  return "LOW";
}

export const SUGGESTED_ACTIONS = ["PREPARE_DIAGNOSTIC", "REVIEW_EVIDENCE", "AUDIT_SITE", "ADD_WEBSITE", "MONITOR"] as const;
export type SuggestedAction = (typeof SUGGESTED_ACTIONS)[number];

/** Evidência já filtrada como válida (HUMAN_VERIFIED e vigente). */
export interface ValidEvidence {
  readonly id: string;
  readonly signalCode: SignalCode;
  readonly observedValue: unknown;
  readonly observedAt: Date;
}

export interface ScoringLead {
  readonly id: string;
  readonly niche: NicheCode | null;
  readonly municipalityId: number | null;
  readonly website: string | null;
  readonly phone: string | null;
  readonly email: string | null;
}

export interface ScoringProfile {
  readonly niches: readonly NicheCode[];
  readonly municipalityIds: readonly number[];
}

export interface LeadServiceScore {
  readonly service: ServiceCode;
  readonly points: number;
  readonly scoreClass: ScoreClass;
  readonly coverage: number;
  readonly confidence: ConfidenceLevel;
  readonly factors: ScoreFactors;
  /** Evidências que entraram no cálculo (referência do snapshot). */
  readonly evidenceIds: readonly string[];
  readonly latestEvidenceAt: Date | null;
  readonly action: SuggestedAction;
  readonly methodologyVersion: string;
}

const ratio = (n: number, d: number) => Math.round((n / d) * 1000) / 1000;

/** Fatores do score v1 para um serviço; ver tabela em docs/SCORING.md. */
export function scoreFactors(
  service: ServiceCode,
  lead: ScoringLead,
  profile: ScoringProfile,
  evidences: readonly ValidEvidence[],
): { factors: ScoreFactors; used: ValidEvidence[] } {
  const relevant = SERVICE_SIGNALS[service];
  const latest = new Map<SignalCode, ValidEvidence>();
  for (const e of evidences) {
    if (!relevant.includes(e.signalCode)) continue;
    const current = latest.get(e.signalCode);
    if (!current || e.observedAt > current.observedAt || (e.observedAt.getTime() === current.observedAt.getTime() && e.id > current.id)) {
      latest.set(e.signalCode, e);
    }
  }
  const used = [...latest.values()].sort((a, b) => (a.signalCode < b.signalCode ? -1 : 1));
  const readings = used.map((e) => readSignal(e.signalCode, e.observedValue, "HUMAN_VERIFIED")).filter((r) => r !== "unknown");

  const technicalNeed = readings.length === 0 ? null : ratio(readings.filter((r) => r === "issue").length, readings.length);

  const nicheMatch = lead.niche !== null && profile.niches.includes(lead.niche);
  const cityMatch = lead.municipalityId !== null && profile.municipalityIds.includes(lead.municipalityId);
  const serviceFit = lead.niche === null ? null : nicheMatch && cityMatch ? 1 : nicheMatch || cityMatch ? 0.5 : 0;

  // Canais públicos de contato: presença é observável; campo vazio não prova ausência.
  const channels = [lead.website, lead.phone, lead.email].filter((v) => v !== null && v.length > 0).length;
  const commercialSignals = channels === 0 ? null : ratio(channels, 3);

  // Sem fonte com evidência de capacidade: nunca inventar orçamento (SCORING.md).
  const commercialCapacity = null;

  const dataQuality = relevant.length === 0 ? null : ratio(used.length, relevant.length);

  return { factors: { technicalNeed, serviceFit, commercialSignals, commercialCapacity, dataQuality }, used };
}

export function suggestAction(
  service: ServiceCode,
  lead: Pick<ScoringLead, "website">,
  scoreClass: ScoreClass,
  confidence: ConfidenceLevel,
  usedEvidences: number,
): SuggestedAction {
  const needsSite = SERVICE_SIGNALS[service].length > 0;
  if (needsSite && !lead.website) return "ADD_WEBSITE";
  if (needsSite && usedEvidences === 0) return "AUDIT_SITE";
  if (confidence === "LOW") return "REVIEW_EVIDENCE";
  if (scoreClass !== "C") return "PREPARE_DIAGNOSTIC";
  return "MONITOR";
}

export function scoreLeadService(
  service: ServiceCode,
  lead: ScoringLead,
  profile: ScoringProfile,
  evidences: readonly ValidEvidence[],
): LeadServiceScore {
  const { factors, used } = scoreFactors(service, lead, profile, evidences);
  const score = computeServiceScore(factors);
  const confidence = confidenceLevel(score.coverage);
  const latestEvidenceAt = used.reduce<Date | null>((max, e) => (max === null || e.observedAt > max ? e.observedAt : max), null);
  return {
    service,
    points: score.points,
    scoreClass: score.scoreClass,
    coverage: Math.round(score.coverage * 1000) / 1000,
    confidence,
    factors,
    evidenceIds: used.map((e) => e.id),
    latestEvidenceAt,
    action: suggestAction(service, lead, score.scoreClass, confidence, used.length),
    methodologyVersion: RADAR_METHODOLOGY_VERSION,
  };
}

/** Melhor serviço do lead: mesma ordem do radar. */
export function bestService(scores: readonly LeadServiceScore[]): LeadServiceScore | undefined {
  return [...scores].sort((a, b) => compareScores(a, b) || (a.service < b.service ? -1 : 1))[0];
}

/** Desempate do SCORING.md: pontos, confiança (cobertura), atualidade e, por fim, ID. */
export function compareRadarEntries(
  a: { points: number; coverage: number; latestEvidenceAt: Date | null; leadId: string },
  b: { points: number; coverage: number; latestEvidenceAt: Date | null; leadId: string },
): number {
  return compareScores(a, b) || (a.leadId < b.leadId ? -1 : a.leadId > b.leadId ? 1 : 0);
}

function compareScores(
  a: { points: number; coverage: number; latestEvidenceAt: Date | null },
  b: { points: number; coverage: number; latestEvidenceAt: Date | null },
): number {
  if (a.points !== b.points) return b.points - a.points;
  if (a.coverage !== b.coverage) return b.coverage - a.coverage;
  const ta = a.latestEvidenceAt?.getTime() ?? -Infinity;
  const tb = b.latestEvidenceAt?.getTime() ?? -Infinity;
  if (ta !== tb) return tb > ta ? 1 : -1;
  return 0;
}

/** Segunda-feira (data local de São Paulo, YYYY-MM-DD) da semana que contém `at`. */
export function radarWeekStart(at: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: RADAR_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const weekday = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(get("weekday"));
  const local = new Date(Date.UTC(Number(get("year")), Number(get("month")) - 1, Number(get("day"))));
  local.setUTCDate(local.getUTCDate() - weekday);
  return local.toISOString().slice(0, 10);
}

/** O agendamento automático roda a partir de segunda às 6h (São Paulo). */
export function isScheduledRadarWindow(at: Date): boolean {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: RADAR_TIME_ZONE, weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(
    at,
  );
  const weekday = parts.find((p) => p.type === "weekday")?.value;
  const hour = Number(parts.find((p) => p.type === "hour")?.value);
  return weekday !== "Mon" || hour >= 6;
}

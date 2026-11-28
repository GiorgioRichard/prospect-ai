import type { ServiceScoreView } from "@prospect-ai/contracts";
import type { ConfidenceLevel, ScoreFactor, SuggestedAction } from "@prospect-ai/domain";

export const CONFIDENCE_LABELS: Readonly<Record<ConfidenceLevel, string>> = {
  HIGH: "Alta",
  MEDIUM: "Média",
  LOW: "Baixa",
};

export const ACTION_LABELS: Readonly<Record<SuggestedAction, string>> = {
  PREPARE_DIAGNOSTIC: "Preparar diagnóstico",
  REVIEW_EVIDENCE: "Revisar dados antes de priorizar",
  AUDIT_SITE: "Auditar o site e revisar as evidências",
  ADD_WEBSITE: "Confirmar se a empresa tem site",
  MONITOR: "Acompanhar",
};

export const FACTOR_LABELS: Readonly<Record<ScoreFactor, string>> = {
  technicalNeed: "Necessidade técnica",
  serviceFit: "Aderência ao perfil",
  commercialSignals: "Sinais comerciais",
  commercialCapacity: "Capacidade comercial",
  dataQuality: "Qualidade dos dados",
};

export const FACTOR_ORDER: readonly ScoreFactor[] = [
  "technicalNeed",
  "serviceFit",
  "commercialSignals",
  "commercialCapacity",
  "dataQuality",
];

/** "72%" ou "desconhecido" (dado desconhecido não pontua). */
export function formatFactor(value: number | null): string {
  return value === null ? "desconhecido" : `${Math.round(value * 100)}%`;
}

export function scoreLabel(score: Pick<ServiceScoreView, "points" | "scoreClass">): string {
  return `${score.points} (${score.scoreClass})`;
}

export const CONFIDENCE_STYLES: Readonly<Record<ConfidenceLevel, string>> = {
  HIGH: "text-success",
  MEDIUM: "text-text",
  LOW: "text-danger",
};

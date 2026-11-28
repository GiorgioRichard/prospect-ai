/**
 * Pipeline comercial (docs/DESIGN-SYSTEM.md; SRS RF08). Toda mudança de etapa registra autor e data.
 * Movimento livre (pular, voltar, reabrir) para refletir a realidade; Perdido exige motivo.
 */
export const PIPELINE_STAGES = [
  "NEW",
  "CONTACTED",
  "REPLIED",
  "INTERESTED",
  "PREVIEW_SENT",
  "NEGOTIATING",
  "WON",
  "LOST",
] as const;
export type PipelineStage = (typeof PIPELINE_STAGES)[number];

export const STAGE_LABELS: Readonly<Record<PipelineStage, string>> = {
  NEW: "Novo",
  CONTACTED: "Contatado",
  REPLIED: "Respondeu",
  INTERESTED: "Interessado",
  PREVIEW_SENT: "Prévia enviada",
  NEGOTIATING: "Em negociação",
  WON: "Cliente",
  LOST: "Perdido",
};

export const LOST_REASONS = ["NO_RESPONSE", "NOT_INTERESTED", "NO_BUDGET", "CHOSE_COMPETITOR", "BAD_TIMING", "OTHER"] as const;
export type LostReason = (typeof LOST_REASONS)[number];

export const LOST_REASON_LABELS: Readonly<Record<LostReason, string>> = {
  NO_RESPONSE: "Sem resposta",
  NOT_INTERESTED: "Sem interesse",
  NO_BUDGET: "Sem orçamento",
  CHOSE_COMPETITOR: "Escolheu outro fornecedor",
  BAD_TIMING: "Momento inadequado",
  OTHER: "Outro",
};

export const PIPELINE_NOTE_MAX_LENGTH = 1000;

export function isPipelineStage(value: string): value is PipelineStage {
  return (PIPELINE_STAGES as readonly string[]).includes(value);
}

export type StageChangeCheck =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "SAME_STAGE" | "LOST_REASON_REQUIRED" | "LOST_REASON_NOT_ALLOWED" | "NOTE_REQUIRED" };

/** Valida uma mudança de etapa. Motivo de perda só (e sempre) ao mover para Perdido; "Outro" exige nota. */
export function checkStageChange(
  from: PipelineStage,
  to: PipelineStage,
  lostReason: LostReason | null,
  note: string | null,
): StageChangeCheck {
  if (from === to) return { ok: false, reason: "SAME_STAGE" };
  if (to === "LOST" && lostReason === null) return { ok: false, reason: "LOST_REASON_REQUIRED" };
  if (to !== "LOST" && lostReason !== null) return { ok: false, reason: "LOST_REASON_NOT_ALLOWED" };
  if (lostReason === "OTHER" && (note ?? "").trim().length === 0) return { ok: false, reason: "NOTE_REQUIRED" };
  return { ok: true };
}

/** Intenção observável (não inferida do score): só a partir de interação registrada no pipeline. */
export const INTENT_LEVELS = ["NO_INTERACTION", "CONTACTED", "REPLIED", "INTERESTED", "CLIENT", "LOST"] as const;
export type IntentLevel = (typeof INTENT_LEVELS)[number];

export const INTENT_LABELS: Readonly<Record<IntentLevel, string>> = {
  NO_INTERACTION: "Sem interação registrada",
  CONTACTED: "Contatado, sem resposta",
  REPLIED: "Respondeu",
  INTERESTED: "Interesse registrado",
  CLIENT: "Cliente",
  LOST: "Perdido",
};

export function intentFromStage(stage: PipelineStage): IntentLevel {
  switch (stage) {
    case "NEW":
      return "NO_INTERACTION";
    case "CONTACTED":
      return "CONTACTED";
    case "REPLIED":
      return "REPLIED";
    case "INTERESTED":
    case "PREVIEW_SENT":
    case "NEGOTIATING":
      return "INTERESTED";
    case "WON":
      return "CLIENT";
    case "LOST":
      return "LOST";
  }
}

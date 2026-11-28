/**
 * Revisão de evidências (docs/EVIDENCE.md; SRS RF05): aprovação, rejeição, expiração e conflito.
 * O banco reforça imutabilidade e histórico; estas regras decidem o que a API aceita.
 */
import { readSignal, type EvidenceStatus, type SignalCode } from "./signals.js";

export const REVIEW_DECISIONS = ["APPROVE", "REJECT"] as const;
export type ReviewDecision = (typeof REVIEW_DECISIONS)[number];

export const REVIEW_REASONS = ["HUMAN", "TTL", "CONFLICT"] as const;
export type ReviewReason = (typeof REVIEW_REASONS)[number];

export const REVIEW_NOTE_MAX_LENGTH = 1000;

/** Estados que ainda aguardam uma decisão humana. */
export const PENDING_STATUSES: readonly EvidenceStatus[] = ["DETECTED", "PENDING_REVIEW", "AUTO_VERIFIED"];

/** Estados que vencem com o tempo (REJECTED não: a decisão sobre aquela observação continua valendo). */
const EXPIRABLE: ReadonlySet<EvidenceStatus> = new Set([...PENDING_STATUSES, "HUMAN_VERIFIED", "INCONCLUSIVE"]);

/** Estado considerando a validade: vencida conta como EXPIRED mesmo antes da varredura do worker. */
export function effectiveStatus(status: EvidenceStatus, expiresAt: Date | null, now: Date = new Date()): EvidenceStatus {
  if (expiresAt !== null && expiresAt.getTime() <= now.getTime() && EXPIRABLE.has(status)) return "EXPIRED";
  return status;
}

/** Evidência válida para score e diagnóstico: verificada por uma pessoa e dentro da validade. */
export function isValidEvidence(status: EvidenceStatus, expiresAt: Date | null, now: Date = new Date()): boolean {
  return effectiveStatus(status, expiresAt, now) === "HUMAN_VERIFIED";
}

export type ReviewCheck =
  | { readonly ok: true; readonly toStatus: EvidenceStatus }
  | { readonly ok: false; readonly reason: "NOT_REVIEWABLE" | "NOTE_REQUIRED" | "UNCHANGED" };

/**
 * Decide uma revisão humana. Pendentes podem ser aprovadas ou rejeitadas; uma decisão já tomada pode
 * ser revista (fica no histórico). INCONCLUSIVE e EXPIRED não: o caminho é auditar de novo.
 */
export function checkReview(currentStatus: EvidenceStatus, decision: ReviewDecision, note: string | null): ReviewCheck {
  const reviewable = PENDING_STATUSES.includes(currentStatus) || currentStatus === "HUMAN_VERIFIED" || currentStatus === "REJECTED";
  if (!reviewable) return { ok: false, reason: "NOT_REVIEWABLE" };
  const toStatus: EvidenceStatus = decision === "APPROVE" ? "HUMAN_VERIFIED" : "REJECTED";
  if (toStatus === currentStatus) return { ok: false, reason: "UNCHANGED" };
  if (decision === "REJECT" && (note ?? "").trim().length === 0) return { ok: false, reason: "NOTE_REQUIRED" };
  return { ok: true, toStatus };
}

export function canReviewStatus(status: EvidenceStatus): boolean {
  return status !== "INCONCLUSIVE" && status !== "EXPIRED" && status !== "RESOLVED";
}

export interface ObservedSignal {
  readonly signalCode: SignalCode;
  readonly observedValue: unknown;
  readonly status: EvidenceStatus;
}

/**
 * Conflito: a nova observação contradiz a última evidência verificada (vigente) do mesmo sinal
 * ("sem problema" virou "ponto de atenção" ou o contrário). Leituras inconclusivas não contam.
 */
export function conflictsWithVerified(next: ObservedSignal, verified: ObservedSignal): boolean {
  if (next.signalCode !== verified.signalCode || verified.status !== "HUMAN_VERIFIED") return false;
  const a = readSignal(next.signalCode, next.observedValue, next.status);
  const b = readSignal(verified.signalCode, verified.observedValue, verified.status);
  return a !== "unknown" && b !== "unknown" && a !== b;
}

/** Precisão da amostra revisada (PRD: meta inicial >= 90% em 100 verificações humanas). */
export function reviewPrecision(approved: number, rejected: number): number | null {
  const total = approved + rejected;
  return total === 0 ? null : approved / total;
}

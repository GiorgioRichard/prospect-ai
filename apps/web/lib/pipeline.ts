import type { LeadEvent } from "@prospect-ai/contracts";
import {
  LOST_REASON_LABELS,
  MESSAGE_CHANNEL_LABELS,
  STAGE_LABELS,
  SUPPRESSION_REASON_LABELS,
  type PipelineStage,
  type SuppressionReason,
} from "@prospect-ai/domain";
import type { PillTone } from "@/components/ui";
import { workTypeListText } from "./work-types";

const DAY_MS = 24 * 60 * 60 * 1000;

/** "hoje", "1 dia", "12 dias" (tempo desde a última mudança de etapa). */
export function timeInStage(since: Date, now: Date): string {
  const days = Math.floor((now.getTime() - since.getTime()) / DAY_MS);
  if (days <= 0) return "menos de 1 dia";
  return days === 1 ? "1 dia" : `${days} dias`;
}

/** Texto do evento na linha do tempo, sem expor IDs de pessoas. */
export function describeLeadEvent(event: LeadEvent, currentUserId: string): { title: string; detail: string | null } {
  const who = event.actorId === null ? "Sistema" : event.actorId === currentUserId ? "Você" : "Outro membro";
  switch (event.type) {
    case "STAGE_CHANGED": {
      const reason = event.payload.lostReason ? ` (${LOST_REASON_LABELS[event.payload.lostReason]})` : "";
      return {
        title: `${who} moveu de ${STAGE_LABELS[event.payload.from]} para ${STAGE_LABELS[event.payload.to]}${reason}`,
        detail: event.payload.note,
      };
    }
    case "NOTE":
      return { title: `${who} anotou`, detail: event.payload.text };
    case "MESSAGE_SENT":
      return { title: `${who} confirmou o envio de mensagem por ${MESSAGE_CHANNEL_LABELS[event.payload.channel]}`, detail: null };
    case "OPT_OUT":
      return { title: `${who} registrou opt-out (${SUPPRESSION_REASON_LABELS[event.payload.reason as SuppressionReason] ?? event.payload.reason})`, detail: null };
    case "LEAD_MERGED":
      return { title: `${who} juntou com o duplicado “${event.payload.mergedName}”`, detail: null };
    case "WORK_TYPES_CHANGED":
      return {
        title: `${who} ${event.payload.acceptedSuggestion ? "aceitou a sugestão e mudou" : "mudou"} o tipo de trabalho`,
        detail: `De: ${workTypeListText(event.payload.from)}. Para: ${workTypeListText(event.payload.to)}.`,
      };
  }
}

/** Tom da etiqueta de cada etapa (o texto da etapa sempre acompanha a cor). */
export const STAGE_TONES: Readonly<Record<PipelineStage, PillTone>> = {
  NEW: "neutral",
  CONTACTED: "info",
  REPLIED: "primary",
  INTERESTED: "primary",
  PREVIEW_SENT: "warning",
  NEGOTIATING: "warning",
  WON: "success",
  LOST: "danger",
};

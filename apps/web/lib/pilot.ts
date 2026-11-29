const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const pctFmt = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });

/** Centavos para R$ (dinheiro sempre em centavos no armazenamento). */
export const formatCents = (cents: number | null) => (cents === null ? "—" : brl.format(cents / 100));

/** Razão 0–1 em %; "—" quando não há base (nunca inventa taxa). */
export const formatRatio = (value: number | null) => (value === null ? "—" : pctFmt.format(value));

/** Horas em texto curto: "6 h" ou "2,5 dias". */
export function formatHours(hours: number | null): string {
  if (hours === null) return "—";
  if (hours < 48) return `${hours.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} h`;
  return `${(hours / 24).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} dias`;
}

export const GATE_STATUS_LABELS = { PASS: "Aprovado", FAIL: "Reprovado", PENDING: "Pendente" } as const;
export const GATE_STATUS_STYLES = { PASS: "text-success", FAIL: "text-danger", PENDING: "text-muted" } as const;

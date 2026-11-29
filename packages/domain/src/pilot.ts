/**
 * Piloto (BACKLOG E11; PRD "Métricas do piloto"; ROADMAP gates). Métricas calculadas a partir
 * dos dados do workspace, sem promessa de conversão. Se um gate falha, não se avança pelo calendário.
 */
import type { NicheCode } from "./catalog.js";
import type { LostReason, PipelineStage } from "./pipeline.js";

export const PILOT_DEFAULTS = { targetCompanies: 300, precisionTarget: 0.9, sampleTarget: 100, segments: 3 } as const;

export const PILOT_GATES = [
  "G1_ISOLATION",
  "G2_SOURCES",
  "G3_PRECISION",
  "G4_JOURNEY",
  "HMAC_KEY_BACKUP",
  "PROXY_LOGS",
  "RESTORE_DRILL",
  "PENTEST",
  "LEGAL_REVIEW",
] as const;
export type PilotGate = (typeof PILOT_GATES)[number];

/** Gates calculados pelo sistema; os demais são marcados por uma pessoa com nota de evidência. */
export const AUTOMATIC_GATES: ReadonlySet<PilotGate> = new Set(["G3_PRECISION", "G4_JOURNEY"]);

export const PILOT_GATE_LABELS: Readonly<Record<PilotGate, string>> = {
  G1_ISOLATION: "G1 · Isolamento validado (RLS e rede isolada do worker de auditoria)",
  G2_SOURCES: "G2 · Fontes licenciadas e cobertura de campos avaliada",
  G3_PRECISION: "G3 · Precisão de sinais na meta, com amostra mínima",
  G4_JOURNEY: "G4 · Jornada completa e supressão testada",
  HMAC_KEY_BACKUP: "Backup da chave de supressão (ADR-009) em cofre",
  PROXY_LOGS: "Proxy/CDN sem registrar /r/* (ADR-010)",
  RESTORE_DRILL: "Restauração de backup testada (RPO 24h / RTO 4h)",
  PENTEST: "Teste de penetração",
  LEGAL_REVIEW: "Revisão jurídica e LGPD",
};

export const GATE_STATUSES = ["PASS", "FAIL", "PENDING"] as const;
export type GateStatus = (typeof GATE_STATUSES)[number];

export const PILOT_DECISIONS = ["GO", "NO_GO", "ITERATE"] as const;
export type PilotDecision = (typeof PILOT_DECISIONS)[number];

export const PILOT_DECISION_LABELS: Readonly<Record<PilotDecision, string>> = {
  GO: "Seguir (go)",
  NO_GO: "Não seguir (no-go)",
  ITERATE: "Iterar e repetir o piloto",
};

// ---------------------------------------------------------------- estatística

/** Percentil por posição mais próxima (nearest-rank); null sem dados. */
export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[rank - 1] ?? null;
}

export const median = (values: readonly number[]) => percentile(values, 50);

/** Razão com 3 casas; null quando o denominador é zero (não inventa taxa). */
export function ratio(numerator: number, denominator: number): number | null {
  return denominator === 0 ? null : Math.round((numerator / denominator) * 1000) / 1000;
}

// ---------------------------------------------------------------- métricas

export interface PilotLeadInput {
  readonly id: string;
  readonly niche: NicheCode | null;
  readonly stage: PipelineStage;
  readonly website: string | null;
  readonly phone: string | null;
  readonly email: string | null;
  readonly street: string | null;
  readonly createdAt: Date;
  readonly providers: readonly string[];
}

export interface PilotEventInput {
  readonly leadId: string;
  readonly type: string;
  readonly payload: unknown;
  readonly createdAt: Date;
}

export interface PilotInput {
  readonly segments: readonly NicheCode[];
  readonly targetCompanies: number;
  readonly precisionTarget: number;
  readonly sampleTarget: number;
  readonly leads: readonly PilotLeadInput[];
  readonly events: readonly PilotEventInput[];
  /** Última decisão humana por evidência dos leads do piloto. */
  readonly reviewDecisions: readonly { leadId: string; decision: "APPROVE" | "REJECT" }[];
  /** Primeiro diagnóstico pronto de cada lead. */
  readonly firstDiagnosticReadyAt: ReadonlyMap<string, Date>;
  readonly leadsWithShare: ReadonlySet<string>;
  readonly leadsWithVerifiedEvidence: ReadonlySet<string>;
  readonly suppressionCount: number;
  readonly costCents: number;
}

const CONTACTED_OR_LATER: ReadonlySet<PipelineStage> = new Set(["CONTACTED", "REPLIED", "INTERESTED", "PREVIEW_SENT", "NEGOTIATING", "WON"]);
const REPLIED_OR_LATER: ReadonlySet<PipelineStage> = new Set(["REPLIED", "INTERESTED", "PREVIEW_SENT", "NEGOTIATING", "WON"]);
const INTERESTED_OR_LATER: ReadonlySet<PipelineStage> = new Set(["INTERESTED", "PREVIEW_SENT", "NEGOTIATING", "WON"]);

const asRecord = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {});

export interface PilotMetrics {
  readonly companies: { total: number; target: number; bySegment: Record<string, number>; bySource: Record<string, number> };
  readonly coverage: {
    readonly segment: NicheCode | "ALL";
    readonly total: number;
    readonly website: number | null;
    readonly phone: number | null;
    readonly email: number | null;
    readonly address: number | null;
  }[];
  readonly precision: { approved: number; rejected: number; value: number | null; target: number; sample: number; sampleTarget: number };
  readonly timeToDiagnosticHours: { count: number; median: number | null; p90: number | null };
  readonly funnel: { companies: number; contacted: number; replied: number; interested: number; won: number; lost: number };
  readonly responseRate: number | null;
  readonly lostReasons: Partial<Record<LostReason | "UNKNOWN", number>>;
  readonly cost: { totalCents: number; opportunities: number; perOpportunityCents: number | null };
  readonly journey: { audited: boolean; diagnosticShared: boolean; messageSent: boolean; suppressionTested: boolean };
}

/**
 * Resumo de um lead do piloto: o que as métricas precisam dos eventos, revisões e diagnósticos.
 * A API monta este resumo agregando no banco (ADR-011), sem carregar todos os eventos.
 */
export interface PilotLeadSummary extends PilotLeadInput {
  /** Etapas de destino dos eventos STAGE_CHANGED (a etapa atual entra à parte). */
  readonly reachedStages: readonly string[];
  readonly messageSent: boolean;
  /** Motivo do STAGE_CHANGED para LOST mais recente (null se não houver ou não for texto). */
  readonly lostReason: string | null;
  readonly firstDiagnosticReadyAt: Date | null;
  readonly diagnosticShared: boolean;
  readonly verifiedEvidence: boolean;
}

export interface PilotSummaryInput {
  readonly segments: readonly NicheCode[];
  readonly targetCompanies: number;
  readonly precisionTarget: number;
  readonly sampleTarget: number;
  readonly leads: readonly PilotLeadSummary[];
  /** Contagem da última decisão humana por evidência dos leads do piloto. */
  readonly reviews: { readonly approved: number; readonly rejected: number };
  readonly suppressionCount: number;
  readonly costCents: number;
}

/** Converte os dados brutos (eventos, revisões, diagnósticos) no resumo por lead. */
export function summarizePilotInput(input: PilotInput): PilotSummaryInput {
  const eventsByLead = new Map<string, PilotEventInput[]>();
  for (const e of input.events) {
    const list = eventsByLead.get(e.leadId);
    if (list) list.push(e);
    else eventsByLead.set(e.leadId, [e]);
  }
  const leads = input.leads.map((lead): PilotLeadSummary => {
    const events = eventsByLead.get(lead.id) ?? [];
    const reachedStages: string[] = [];
    for (const e of events) {
      if (e.type !== "STAGE_CHANGED") continue;
      const to = asRecord(e.payload)["to"];
      if (typeof to === "string") reachedStages.push(to);
    }
    const lastLost = events
      .filter((e) => e.type === "STAGE_CHANGED" && asRecord(e.payload)["to"] === "LOST")
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
    const reason = asRecord(lastLost?.payload)["lostReason"];
    return {
      ...lead,
      reachedStages,
      messageSent: events.some((e) => e.type === "MESSAGE_SENT"),
      lostReason: typeof reason === "string" ? reason : null,
      firstDiagnosticReadyAt: input.firstDiagnosticReadyAt.get(lead.id) ?? null,
      diagnosticShared: input.leadsWithShare.has(lead.id),
      verifiedEvidence: input.leadsWithVerifiedEvidence.has(lead.id),
    };
  });
  const approved = input.reviewDecisions.filter((d) => d.decision === "APPROVE").length;
  return {
    segments: input.segments,
    targetCompanies: input.targetCompanies,
    precisionTarget: input.precisionTarget,
    sampleTarget: input.sampleTarget,
    leads,
    reviews: { approved, rejected: input.reviewDecisions.length - approved },
    suppressionCount: input.suppressionCount,
    costCents: input.costCents,
  };
}

/** Calcula as métricas do PRD a partir dos dados do piloto (função pura, testável). */
export function computePilotMetrics(input: PilotInput): PilotMetrics {
  return computePilotMetricsFromSummary(summarizePilotInput(input));
}

/** Calcula as métricas do PRD a partir do resumo por lead (função pura, testável). */
export function computePilotMetricsFromSummary(input: PilotSummaryInput): PilotMetrics {
  const reachedOf = (lead: PilotLeadSummary): Set<string> => new Set([lead.stage, ...lead.reachedStages]);
  const hasAny = (reached: Set<string>, set: ReadonlySet<PipelineStage>) => [...reached].some((s) => set.has(s as PipelineStage));

  // Empresas e fontes
  const bySegment: Record<string, number> = {};
  const bySource: Record<string, number> = {};
  for (const l of input.leads) {
    const seg = l.niche ?? "UNKNOWN";
    bySegment[seg] = (bySegment[seg] ?? 0) + 1;
    for (const p of new Set(l.providers)) bySource[p] = (bySource[p] ?? 0) + 1;
  }

  // Cobertura de campos
  const coverageOf = (segment: NicheCode | "ALL") => {
    const leads = segment === "ALL" ? input.leads : input.leads.filter((l) => l.niche === segment);
    const share = (pick: (l: PilotLeadInput) => string | null) => ratio(leads.filter((l) => (pick(l) ?? "").trim() !== "").length, leads.length);
    return {
      segment,
      total: leads.length,
      website: share((l) => l.website),
      phone: share((l) => l.phone),
      email: share((l) => l.email),
      address: share((l) => l.street),
    };
  };

  // Precisão
  const { approved, rejected } = input.reviews;

  // Tempo até diagnóstico (horas, a partir da criação do lead)
  const hours: number[] = [];
  for (const l of input.leads) {
    const ready = l.firstDiagnosticReadyAt;
    if (ready) hours.push(Math.max(0, Math.round(((ready.getTime() - l.createdAt.getTime()) / 3_600_000) * 10) / 10));
  }

  // Funil
  let contacted = 0;
  let replied = 0;
  let interested = 0;
  let won = 0;
  let lost = 0;
  const lostReasons: Partial<Record<LostReason | "UNKNOWN", number>> = {};
  for (const l of input.leads) {
    const reached = reachedOf(l);
    if (l.messageSent || hasAny(reached, CONTACTED_OR_LATER)) contacted++;
    if (hasAny(reached, REPLIED_OR_LATER)) replied++;
    if (hasAny(reached, INTERESTED_OR_LATER)) interested++;
    if (l.stage === "WON") won++;
    if (l.stage === "LOST") {
      lost++;
      const key = (l.lostReason ?? "UNKNOWN") as LostReason | "UNKNOWN";
      lostReasons[key] = (lostReasons[key] ?? 0) + 1;
    }
  }

  return {
    companies: { total: input.leads.length, target: input.targetCompanies, bySegment, bySource },
    coverage: [coverageOf("ALL"), ...input.segments.map(coverageOf)],
    precision: {
      approved,
      rejected,
      value: ratio(approved, approved + rejected),
      target: input.precisionTarget,
      sample: approved + rejected,
      sampleTarget: input.sampleTarget,
    },
    timeToDiagnosticHours: { count: hours.length, median: median(hours), p90: percentile(hours, 90) },
    funnel: { companies: input.leads.length, contacted, replied, interested, won, lost },
    responseRate: ratio(replied, contacted),
    lostReasons,
    cost: {
      totalCents: input.costCents,
      opportunities: interested,
      perOpportunityCents: interested === 0 ? null : Math.round(input.costCents / interested),
    },
    journey: {
      audited: input.leads.some((l) => l.verifiedEvidence),
      diagnosticShared: input.leads.some((l) => l.diagnosticShared),
      messageSent: input.leads.some((l) => l.messageSent),
      suppressionTested: input.suppressionCount > 0,
    },
  };
}

/** Gates automáticos: G3 (precisão na meta com amostra mínima) e G4 (jornada completa e supressão). */
export function automaticGateStatus(gate: "G3_PRECISION" | "G4_JOURNEY", metrics: PilotMetrics): GateStatus {
  if (gate === "G3_PRECISION") {
    const p = metrics.precision;
    if (p.sample < p.sampleTarget || p.value === null) return "PENDING";
    return p.value >= p.target ? "PASS" : "FAIL";
  }
  const j = metrics.journey;
  return j.audited && j.diagnosticShared && j.messageSent && j.suppressionTested ? "PASS" : "PENDING";
}

/** Linhas CSV (sem fórmulas: valores numéricos e rótulos fixos). */
export function pilotMetricsCsv(metrics: PilotMetrics): string {
  const rows: (string | number | null)[][] = [
    ["metrica", "valor"],
    ["empresas", metrics.companies.total],
    ["meta_empresas", metrics.companies.target],
    ["precisao", metrics.precision.value],
    ["amostra_revisada", metrics.precision.sample],
    ["tempo_ate_diagnostico_mediana_h", metrics.timeToDiagnosticHours.median],
    ["tempo_ate_diagnostico_p90_h", metrics.timeToDiagnosticHours.p90],
    ["contatados", metrics.funnel.contacted],
    ["responderam", metrics.funnel.replied],
    ["taxa_resposta", metrics.responseRate],
    ["interessados", metrics.funnel.interested],
    ["clientes", metrics.funnel.won],
    ["perdidos", metrics.funnel.lost],
    ["custo_total_centavos", metrics.cost.totalCents],
    ["custo_por_oportunidade_centavos", metrics.cost.perOpportunityCents],
    ...metrics.coverage.flatMap((c) => [
      [`cobertura_site_${c.segment}`, c.website],
      [`cobertura_telefone_${c.segment}`, c.phone],
      [`cobertura_email_${c.segment}`, c.email],
      [`cobertura_endereco_${c.segment}`, c.address],
    ]),
  ];
  return `${rows.map((r) => r.map((v) => (v === null ? "" : String(v))).join(";")).join("\r\n")}\r\n`;
}

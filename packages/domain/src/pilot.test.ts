import { describe, expect, it } from "vitest";
import { automaticGateStatus, computePilotMetrics, computePilotMetricsFromSummary, median, percentile, pilotMetricsCsv, ratio, summarizePilotInput, type PilotInput, type PilotLeadInput } from "./pilot.js";

const created = new Date("2026-11-01T00:00:00Z");
const lead = (id: string, over: Partial<PilotLeadInput> = {}): PilotLeadInput => ({
  id,
  niche: "DENTISTRY",
  stage: "NEW",
  website: null,
  phone: null,
  email: null,
  street: null,
  createdAt: created,
  providers: ["OSM"],
  ...over,
});
const stage = (leadId: string, to: string, lostReason: string | null = null, at = "2026-11-10T00:00:00Z") => ({
  leadId,
  type: "STAGE_CHANGED",
  payload: { from: "NEW", to, lostReason, note: null },
  createdAt: new Date(at),
});

const base = (over: Partial<PilotInput> = {}): PilotInput => ({
  segments: ["DENTISTRY", "LAW"],
  targetCompanies: 300,
  precisionTarget: 0.9,
  sampleTarget: 10,
  leads: [],
  events: [],
  reviewDecisions: [],
  firstDiagnosticReadyAt: new Map(),
  leadsWithShare: new Set(),
  leadsWithVerifiedEvidence: new Set(),
  suppressionCount: 0,
  costCents: 0,
  ...over,
});

describe("estatística", () => {
  it("mediana, p90 (nearest-rank) e razão sem inventar taxa", () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([1, 2, 3, 4])).toBe(2);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90)).toBe(9);
    expect(median([])).toBeNull();
    expect(ratio(1, 3)).toBe(0.333);
    expect(ratio(1, 0)).toBeNull();
  });
});

describe("métricas do piloto", () => {
  it("cenário completo: cobertura, funil, resposta, perdas, tempo e custo", () => {
    const leads = [
      lead("a", { website: "a.com", phone: "1", stage: "WON" }),
      lead("b", { website: "b.com", stage: "LOST" }),
      lead("c", { niche: "LAW", email: "c@x.com", street: "Rua", stage: "CONTACTED", providers: ["CSV"] }),
      lead("d", { niche: "LAW" }),
    ];
    const m = computePilotMetrics(
      base({
        leads,
        events: [
          stage("a", "CONTACTED"),
          stage("a", "INTERESTED"),
          stage("a", "WON"),
          { leadId: "b", type: "MESSAGE_SENT", payload: {}, createdAt: new Date("2026-11-05T00:00:00Z") },
          stage("b", "REPLIED"),
          stage("b", "LOST", "NO_BUDGET", "2026-11-12T00:00:00Z"),
        ],
        reviewDecisions: [
          { leadId: "a", decision: "APPROVE" },
          { leadId: "a", decision: "APPROVE" },
          { leadId: "b", decision: "REJECT" },
          { leadId: "b", decision: "APPROVE" },
        ],
        firstDiagnosticReadyAt: new Map([
          ["a", new Date("2026-11-01T06:00:00Z")],
          ["b", new Date("2026-11-02T00:00:00Z")],
        ]),
        costCents: 100_000,
      }),
    );
    expect(m.companies).toMatchObject({ total: 4, target: 300, bySegment: { DENTISTRY: 2, LAW: 2 }, bySource: { OSM: 3, CSV: 1 } });
    expect(m.coverage[0]).toEqual({ segment: "ALL", total: 4, website: 0.5, phone: 0.25, email: 0.25, address: 0.25 });
    expect(m.coverage[2]).toMatchObject({ segment: "LAW", total: 2, website: 0, email: 0.5 });
    expect(m.precision).toMatchObject({ approved: 3, rejected: 1, value: 0.75, sample: 4 });
    expect(m.timeToDiagnosticHours).toEqual({ count: 2, median: 6, p90: 24 });
    expect(m.funnel).toEqual({ companies: 4, contacted: 3, replied: 2, interested: 1, won: 1, lost: 1 });
    expect(m.responseRate).toBe(0.667);
    expect(m.lostReasons).toEqual({ NO_BUDGET: 1 });
    expect(m.cost).toEqual({ totalCents: 100_000, opportunities: 1, perOpportunityCents: 100_000 });
  });

  it("sem dados não inventa números", () => {
    const m = computePilotMetrics(base());
    expect(m.precision.value).toBeNull();
    expect(m.responseRate).toBeNull();
    expect(m.cost.perOpportunityCents).toBeNull();
    expect(m.timeToDiagnosticHours.median).toBeNull();
  });
});

describe("resumo por lead (ADR-011)", () => {
  it("resume eventos: destinos válidos, envio, perda mais recente e flags de diagnóstico", () => {
    const summary = summarizePilotInput(
      base({
        leads: [lead("a", { stage: "LOST" }), lead("b")],
        events: [
          { leadId: "a", type: "MESSAGE_SENT", payload: {}, createdAt: created },
          stage("a", "LOST", "NO_BUDGET", "2026-11-05T00:00:00Z"),
          stage("a", "LOST", "OTHER", "2026-11-09T00:00:00Z"),
          { leadId: "a", type: "STAGE_CHANGED", payload: { to: 5 }, createdAt: created },
          stage("x", "WON"),
        ],
        reviewDecisions: [{ leadId: "a", decision: "REJECT" }],
        firstDiagnosticReadyAt: new Map([["b", created]]),
        leadsWithShare: new Set(["b"]),
      }),
    );
    expect(summary.leads[0]).toMatchObject({ reachedStages: ["LOST", "LOST"], messageSent: true, lostReason: "OTHER", diagnosticShared: false });
    expect(summary.leads[1]).toMatchObject({ reachedStages: [], messageSent: false, lostReason: null, firstDiagnosticReadyAt: created, diagnosticShared: true });
    expect(summary.reviews).toEqual({ approved: 0, rejected: 1 });
  });

  it("perda sem motivo em texto conta como UNKNOWN", () => {
    const m = computePilotMetricsFromSummary({
      ...summarizePilotInput(base()),
      leads: [
        { ...lead("a", { stage: "LOST" }), reachedStages: ["REPLIED"], messageSent: false, lostReason: null, firstDiagnosticReadyAt: null, diagnosticShared: false, verifiedEvidence: true },
      ],
    });
    expect(m.lostReasons).toEqual({ UNKNOWN: 1 });
    expect(m.funnel).toMatchObject({ contacted: 1, replied: 1, lost: 1 });
    expect(m.journey.audited).toBe(true);
  });
});

describe("gates automáticos", () => {
  it("G3 pendente sem amostra; aprovado ou reprovado conforme a meta", () => {
    const decisions = (approve: number, reject: number) => [
      ...Array.from({ length: approve }, () => ({ leadId: "x", decision: "APPROVE" as const })),
      ...Array.from({ length: reject }, () => ({ leadId: "x", decision: "REJECT" as const })),
    ];
    expect(automaticGateStatus("G3_PRECISION", computePilotMetrics(base({ reviewDecisions: decisions(5, 0) })))).toBe("PENDING");
    expect(automaticGateStatus("G3_PRECISION", computePilotMetrics(base({ reviewDecisions: decisions(9, 1) })))).toBe("PASS");
    expect(automaticGateStatus("G3_PRECISION", computePilotMetrics(base({ reviewDecisions: decisions(8, 2) })))).toBe("FAIL");
  });
  it("G4 exige auditoria, diagnóstico compartilhado, envio confirmado e supressão testada", () => {
    const leads = [lead("a")];
    const partial = base({ leads, leadsWithVerifiedEvidence: new Set(["a"]), leadsWithShare: new Set(["a"]) });
    expect(automaticGateStatus("G4_JOURNEY", computePilotMetrics(partial))).toBe("PENDING");
    const full = base({
      ...partial,
      events: [{ leadId: "a", type: "MESSAGE_SENT", payload: {}, createdAt: created }],
      suppressionCount: 1,
    });
    expect(automaticGateStatus("G4_JOURNEY", computePilotMetrics(full))).toBe("PASS");
  });
});

describe("CSV", () => {
  it("separador ; e valores vazios quando não há base", () => {
    const csv = pilotMetricsCsv(computePilotMetrics(base()));
    expect(csv.split("\r\n")[0]).toBe("metrica;valor");
    expect(csv).toContain("precisao;\r\n");
    expect(csv).not.toMatch(/^[=+\-@]/m);
  });
});

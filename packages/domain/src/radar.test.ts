import { describe, expect, it } from "vitest";
import {
  bestService,
  compareRadarEntries,
  confidenceLevel,
  isScheduledRadarWindow,
  radarWeekStart,
  scoreFactors,
  scoreLeadService,
  type ScoringLead,
  type ValidEvidence,
} from "./radar.js";
import { computeServiceScore } from "./scoring.js";

const lead: ScoringLead = {
  id: "00000000-0000-4000-8000-000000000001",
  niche: "DENTISTRY",
  municipalityId: 3550308,
  website: "https://exemplo.com.br",
  phone: "+5511999999999",
  email: null,
};
const profile = { niches: ["DENTISTRY" as const], municipalityIds: [3550308] };
const at = new Date("2026-11-20T12:00:00Z");
const ev = (id: string, signalCode: ValidEvidence["signalCode"], observedValue: unknown, observedAt = at): ValidEvidence => ({
  id,
  signalCode,
  observedValue,
  observedAt,
});

describe("fatores do score v1", () => {
  it("necessidade técnica = fração de pontos de atenção entre sinais relevantes aprovados", () => {
    const { factors, used } = scoreFactors("WEBSITE", lead, profile, [
      ev("a", "HTTPS_VALID", { valid: false }),
      ev("b", "MOBILE_VIEWPORT", { present: true }),
      ev("c", "SEO_CANONICAL", { present: false }), // não é sinal de WEBSITE
    ]);
    expect(factors.technicalNeed).toBe(0.5);
    expect(factors.dataQuality).toBe(0.4); // 2 de 5 sinais relevantes
    expect(used.map((e) => e.id)).toEqual(["a", "b"]);
  });

  it("usa a observação mais recente de cada sinal", () => {
    const { factors, used } = scoreFactors("SEO", lead, profile, [
      ev("old", "SEO_TITLE", { present: false }, new Date("2026-11-01T00:00:00Z")),
      ev("new", "SEO_TITLE", { present: true }),
    ]);
    expect(used.map((e) => e.id)).toEqual(["new"]);
    expect(factors.technicalNeed).toBe(0);
  });

  it("dado desconhecido não pontua: sem evidência, sem nicho, sem canais e capacidade sempre desconhecida", () => {
    const { factors } = scoreFactors("WEBSITE", { ...lead, niche: null, website: null, phone: null }, profile, []);
    expect(factors).toEqual({
      technicalNeed: null,
      serviceFit: null,
      commercialSignals: null,
      commercialCapacity: null,
      dataQuality: 0,
    });
  });

  it("aderência: nicho e cidade = 1, só um = 0,5, nenhum = 0", () => {
    expect(scoreFactors("SEO", lead, profile, []).factors.serviceFit).toBe(1);
    expect(scoreFactors("SEO", { ...lead, municipalityId: 1 }, profile, []).factors.serviceFit).toBe(0.5);
    expect(scoreFactors("SEO", { ...lead, niche: "LAW", municipalityId: 1 }, profile, []).factors.serviceFit).toBe(0);
  });

  it("serviço sem sinais mapeados não tem necessidade técnica nem qualidade", () => {
    const { factors } = scoreFactors("BRANDING", lead, profile, [ev("a", "HTTPS_VALID", { valid: false })]);
    expect(factors.technicalNeed).toBeNull();
    expect(factors.dataQuality).toBeNull();
    expect(factors.commercialSignals).toBe(0.667);
  });
});

describe("score do lead por serviço", () => {
  it("é reproduzível a partir dos fatores do snapshot", () => {
    const score = scoreLeadService("WEBSITE", lead, profile, [
      ev("a", "HTTPS_VALID", { valid: false }),
      ev("b", "HTTP_TO_HTTPS_REDIRECT", { redirects: false }),
      ev("c", "MOBILE_VIEWPORT", { present: false }),
      ev("d", "SEO_TITLE", { present: true }),
      ev("e", "SITE_REACHABLE", { reachable: true }),
    ]);
    // 30*0,6 + 25*1 + 20*0,667 + 10*1 = 66,34 → 66; capacidade desconhecida → cobertura 85%.
    expect(score).toMatchObject({ points: 66, scoreClass: "B", coverage: 0.85, confidence: "HIGH", action: "PREPARE_DIAGNOSTIC" });
    expect(computeServiceScore(score.factors).points).toBe(score.points);
    expect(score.evidenceIds).toEqual(["a", "b", "c", "d", "e"]); // ordenadas pelo código do sinal
    expect(score.latestEvidenceAt).toEqual(at);
  });

  it("ação sugerida segue os dados disponíveis", () => {
    expect(scoreLeadService("WEBSITE", { ...lead, website: null }, profile, []).action).toBe("ADD_WEBSITE");
    expect(scoreLeadService("WEBSITE", lead, profile, []).action).toBe("AUDIT_SITE");
    expect(scoreLeadService("BRANDING", { ...lead, phone: null, email: null, website: null }, profile, []).action).toBe("REVIEW_EVIDENCE");
  });

  it("confiança separada em três níveis", () => {
    expect(confidenceLevel(0.85)).toBe("HIGH");
    expect(confidenceLevel(0.5)).toBe("MEDIUM");
    expect(confidenceLevel(0.45)).toBe("LOW");
  });
});

describe("ordem do radar", () => {
  const base = { points: 70, coverage: 0.8, latestEvidenceAt: at, leadId: "b" };
  it("desempata por pontos, confiança, atualidade e ID", () => {
    expect(compareRadarEntries({ ...base, points: 71 }, base)).toBeLessThan(0);
    expect(compareRadarEntries({ ...base, coverage: 0.9 }, base)).toBeLessThan(0);
    expect(compareRadarEntries({ ...base, latestEvidenceAt: new Date("2026-11-21T00:00:00Z") }, base)).toBeLessThan(0);
    expect(compareRadarEntries({ ...base, latestEvidenceAt: null }, base)).toBeGreaterThan(0);
    expect(compareRadarEntries({ ...base, leadId: "a" }, base)).toBeLessThan(0);
  });
  it("melhor serviço do lead", () => {
    const a = scoreLeadService("SEO", lead, profile, [ev("x", "SEO_TITLE", { present: false })]);
    const b = scoreLeadService("BRANDING", lead, profile, []);
    expect([a.points, b.points]).toEqual([70, 38]);
    expect(bestService([b, a])?.service).toBe("SEO");
  });
});

describe("semana do radar (São Paulo)", () => {
  it("começa na segunda-feira local", () => {
    expect(radarWeekStart(new Date("2026-11-28T12:00:00Z"))).toBe("2026-11-23"); // sábado
    expect(radarWeekStart(new Date("2026-11-30T02:59:00Z"))).toBe("2026-11-23"); // domingo 23:59 em SP
    expect(radarWeekStart(new Date("2026-11-30T03:00:00Z"))).toBe("2026-11-30"); // segunda 00:00 em SP
  });
  it("agendamento só a partir de segunda às 6h", () => {
    expect(isScheduledRadarWindow(new Date("2026-11-30T08:59:00Z"))).toBe(false); // segunda 05:59
    expect(isScheduledRadarWindow(new Date("2026-11-30T09:00:00Z"))).toBe(true); // segunda 06:00
    expect(isScheduledRadarWindow(new Date("2026-12-02T03:00:00Z"))).toBe(true); // quarta
  });
});

import { describe, expect, it } from "vitest";
import { describeEvidence, describeReview, readingOf } from "./evidence";

describe("evidências na interface", () => {
  it("descreve sinais observados em linguagem simples", () => {
    expect(describeEvidence({ signalCode: "HTTPS_VALID", observedValue: { valid: false, error: "tls" }, status: "DETECTED" })).toBe(
      "Sem HTTPS válido (certificado inválido)",
    );
    expect(describeEvidence({ signalCode: "SEO_NOINDEX", observedValue: { noindex: false }, status: "DETECTED" })).toBe(
      "Tecnicamente indexável",
    );
    expect(
      describeEvidence({ signalCode: "SEO_TITLE", observedValue: { present: true, value: "Clínica", length: 7 }, status: "DETECTED" }),
    ).toBe("“Clínica” (7 caracteres)");
  });

  it("inconclusivo nunca vira ausência", () => {
    const ev = { signalCode: "MOBILE_VIEWPORT" as const, observedValue: { present: null, reason: "not_html" }, status: "INCONCLUSIVE" as const };
    expect(describeEvidence(ev)).toBe("Não foi possível verificar");
    expect(readingOf(ev)).toBe("unknown");
    expect(
      describeEvidence({ signalCode: "SITE_REACHABLE", observedValue: { reachable: null, error: "blocked" }, status: "INCONCLUSIVE" }),
    ).toBe("Não foi possível verificar: endereço não público (bloqueado por segurança)");
  });

  it("classifica pontos de atenção", () => {
    expect(readingOf({ signalCode: "HTTPS_VALID", observedValue: { valid: false }, status: "DETECTED" })).toBe("issue");
    expect(readingOf({ signalCode: "SEO_NOINDEX", observedValue: { noindex: false }, status: "DETECTED" })).toBe("ok");
    expect(readingOf({ signalCode: "SEO_ROBOTS_BLOCKS_ALL", observedValue: { blocked: true }, status: "DETECTED" })).toBe("issue");
  });
  it("descreve revisões sem expor IDs", () => {
    const me = "11111111-1111-4111-8111-111111111111";
    expect(describeReview({ reason: "HUMAN", decision: "APPROVE", reviewerId: me }, me)).toBe("Aprovada por você");
    expect(describeReview({ reason: "HUMAN", decision: "REJECT", reviewerId: "x" }, me)).toBe("Rejeitada por outro membro");
    expect(describeReview({ reason: "TTL", decision: null, reviewerId: null }, me)).toBe("Expirou (validade vencida)");
    expect(describeReview({ reason: "CONFLICT", decision: null, reviewerId: null }, me)).toContain("contradiz");
  });
});

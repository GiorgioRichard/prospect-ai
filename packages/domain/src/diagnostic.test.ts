import { describe, expect, it } from "vitest";
import {
  buildDiagnosticContent,
  checkSelection,
  createShareToken,
  describeObservation,
  hashShareToken,
  isShareTokenFormat,
  plainText,
  type DiagnosticEvidenceInput,
} from "./diagnostic.js";

const now = new Date("2026-11-28T12:00:00Z");
const LEAD = "lead-1";
const ev = (id: string, over: Partial<DiagnosticEvidenceInput> = {}): DiagnosticEvidenceInput => ({
  id,
  leadId: LEAD,
  signalCode: "HTTPS_VALID",
  observedValue: { valid: false },
  status: "HUMAN_VERIFIED",
  sourceUrl: "https://exemplo.com.br/",
  methodologyVersion: "audit-http-v1",
  observedAt: new Date("2026-11-20T12:00:00Z"),
  expiresAt: new Date("2026-12-20T12:00:00Z"),
  verifiedAt: new Date("2026-11-21T12:00:00Z"),
  ...over,
});

describe("seleção de evidências (RF11)", () => {
  it("aceita só aprovadas, vigentes e do próprio lead", () => {
    expect(checkSelection(LEAD, ["a"], [ev("a")], now)).toEqual({ ok: true });
    for (const bad of [
      ev("b", { status: "DETECTED" }),
      ev("b", { status: "REJECTED" }),
      ev("b", { expiresAt: new Date("2026-11-27T00:00:00Z") }),
      ev("b", { leadId: "outro" }),
    ]) {
      expect(checkSelection(LEAD, ["b"], [bad], now)).toMatchObject({ ok: false, invalidIds: ["b"] });
    }
    expect(checkSelection(LEAD, ["inexistente"], [], now)).toMatchObject({ ok: false, invalidIds: ["inexistente"] });
    expect(checkSelection(LEAD, [], [], now)).toMatchObject({ ok: false });
  });
  it("no máximo uma evidência por sinal", () => {
    expect(checkSelection(LEAD, ["a", "b"], [ev("a"), ev("b")], now)).toMatchObject({ ok: false, invalidIds: [] });
  });
});

describe("conteúdo do diagnóstico", () => {
  it("pontos de atenção primeiro, com recomendação, fonte e datas", () => {
    const content = buildDiagnosticContent({
      workspaceName: "Agência Exemplo",
      leadName: "Clínica Sorriso",
      city: "São Paulo/SP",
      website: "exemplo.com.br",
      version: 2,
      generatedAt: now,
      evidences: [ev("ok", { signalCode: "SEO_TITLE", observedValue: { present: true, value: "Clínica" } }), ev("issue")],
    });
    expect(content.issues).toBe(1);
    expect(content.findings.map((f) => f.evidenceId)).toEqual(["issue", "ok"]);
    expect(content.findings[0]).toMatchObject({
      reading: "issue",
      observed: "Sem certificado HTTPS válido",
      sourceUrl: "https://exemplo.com.br/",
      verifiedAt: "2026-11-21T12:00:00.000Z",
    });
    expect(content.findings[0]?.recommendation).toContain("HTTPS");
    expect(content.findings[1]?.recommendation).toBeNull();
  });
  it("texto de terceiros vira texto puro e limitado", () => {
    expect(plainText("a\u0000b\u001b[31mc\n\td", 100)).toBe("a b [31mc d");
    expect(plainText("x".repeat(50), 10)).toBe(`${"x".repeat(9)}…`);
    expect(describeObservation("SEO_TITLE", { present: true, value: "<script>alert(1)</script>" })).toBe("Título: “<script>alert(1)</script>”");
  });
});

describe("token do link (ADR-010)", () => {
  it("aleatório, formato fixo e só o hash vai para o banco", () => {
    const a = createShareToken();
    const b = createShareToken();
    expect(a.token).not.toBe(b.token);
    expect(isShareTokenFormat(a.token)).toBe(true);
    expect(a.hash).toBe(hashShareToken(a.token));
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(a.hash).not.toContain(a.token);
    expect(isShareTokenFormat("curto")).toBe(false);
    expect(isShareTokenFormat("../../etc/passwd" + "x".repeat(27))).toBe(false);
  });
});

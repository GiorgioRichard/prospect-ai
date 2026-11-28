import { describe, expect, it } from "vitest";
import { checkReview, conflictsWithVerified, effectiveStatus, isValidEvidence, reviewPrecision } from "./review.js";

const now = new Date("2026-11-28T12:00:00Z");
const past = new Date("2026-11-28T11:59:59Z");
const future = new Date("2026-12-28T12:00:00Z");

describe("effectiveStatus", () => {
  it("vencida conta como EXPIRED, inclusive verificada e inconclusiva", () => {
    expect(effectiveStatus("DETECTED", past, now)).toBe("EXPIRED");
    expect(effectiveStatus("HUMAN_VERIFIED", past, now)).toBe("EXPIRED");
    expect(effectiveStatus("INCONCLUSIVE", now, now)).toBe("EXPIRED");
  });
  it("rejeitada continua rejeitada; sem validade ou vigente não muda", () => {
    expect(effectiveStatus("REJECTED", past, now)).toBe("REJECTED");
    expect(effectiveStatus("DETECTED", null, now)).toBe("DETECTED");
    expect(effectiveStatus("HUMAN_VERIFIED", future, now)).toBe("HUMAN_VERIFIED");
  });
  it("só verificada e vigente é válida", () => {
    expect(isValidEvidence("HUMAN_VERIFIED", future, now)).toBe(true);
    expect(isValidEvidence("HUMAN_VERIFIED", past, now)).toBe(false);
    expect(isValidEvidence("DETECTED", future, now)).toBe(false);
    expect(isValidEvidence("AUTO_VERIFIED", future, now)).toBe(false);
  });
});

describe("checkReview", () => {
  it("aprova e rejeita pendentes", () => {
    expect(checkReview("DETECTED", "APPROVE", null)).toEqual({ ok: true, toStatus: "HUMAN_VERIFIED" });
    expect(checkReview("PENDING_REVIEW", "REJECT", "Site tem HTTPS")).toEqual({ ok: true, toStatus: "REJECTED" });
    expect(checkReview("AUTO_VERIFIED", "APPROVE", null)).toEqual({ ok: true, toStatus: "HUMAN_VERIFIED" });
  });
  it("rejeição exige nota", () => {
    expect(checkReview("DETECTED", "REJECT", "   ")).toEqual({ ok: false, reason: "NOTE_REQUIRED" });
    expect(checkReview("DETECTED", "REJECT", null)).toEqual({ ok: false, reason: "NOTE_REQUIRED" });
  });
  it("permite rever decisão, mas não repetir a mesma", () => {
    expect(checkReview("HUMAN_VERIFIED", "REJECT", "Errei")).toEqual({ ok: true, toStatus: "REJECTED" });
    expect(checkReview("REJECTED", "APPROVE", null)).toEqual({ ok: true, toStatus: "HUMAN_VERIFIED" });
    expect(checkReview("HUMAN_VERIFIED", "APPROVE", null)).toEqual({ ok: false, reason: "UNCHANGED" });
  });
  it("inconclusiva, expirada e resolvida não são revisáveis", () => {
    for (const status of ["INCONCLUSIVE", "EXPIRED", "RESOLVED"] as const) {
      expect(checkReview(status, "APPROVE", null)).toEqual({ ok: false, reason: "NOT_REVIEWABLE" });
    }
  });
});

describe("conflictsWithVerified", () => {
  const verified = { signalCode: "HTTPS_VALID" as const, observedValue: { valid: true }, status: "HUMAN_VERIFIED" as const };
  it("detecta quando a leitura muda", () => {
    expect(conflictsWithVerified({ ...verified, observedValue: { valid: false }, status: "DETECTED" }, verified)).toBe(true);
  });
  it("mesma leitura, inconclusiva ou base não verificada não é conflito", () => {
    expect(conflictsWithVerified({ ...verified, status: "DETECTED" }, verified)).toBe(false);
    expect(conflictsWithVerified({ ...verified, observedValue: {}, status: "INCONCLUSIVE" }, verified)).toBe(false);
    expect(
      conflictsWithVerified({ ...verified, observedValue: { valid: false }, status: "DETECTED" }, { ...verified, status: "REJECTED" }),
    ).toBe(false);
  });
});

describe("reviewPrecision", () => {
  it("aprovadas sobre revisadas; null sem amostra", () => {
    expect(reviewPrecision(9, 1)).toBe(0.9);
    expect(reviewPrecision(0, 0)).toBeNull();
  });
});

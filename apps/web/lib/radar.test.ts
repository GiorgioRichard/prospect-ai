import { describe, expect, it } from "vitest";
import { formatFactor, scoreLabel } from "./radar";

describe("radar na interface", () => {
  it("mostra fator desconhecido sem inventar valor", () => {
    expect(formatFactor(null)).toBe("desconhecido");
    expect(formatFactor(0.667)).toBe("67%");
    expect(formatFactor(0)).toBe("0%");
  });
  it("formata pontos e classe", () => {
    expect(scoreLabel({ points: 68, scoreClass: "B" })).toBe("68 (B)");
  });
});

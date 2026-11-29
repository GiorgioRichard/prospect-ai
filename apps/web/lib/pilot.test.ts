import { describe, expect, it } from "vitest";
import { formatCents, formatHours, formatRatio } from "./pilot";

describe("formatação do piloto", () => {
  it("dinheiro em centavos e taxas sem inventar valor", () => {
    expect(formatCents(123456).replace(/\s/g, " ")).toBe("R$ 1.234,56");
    expect(formatCents(null)).toBe("—");
    expect(formatRatio(0.905)).toBe("90,5%");
    expect(formatRatio(null)).toBe("—");
  });
  it("horas curtas e dias", () => {
    expect(formatHours(6)).toBe("6 h");
    expect(formatHours(60)).toBe("2,5 dias");
    expect(formatHours(null)).toBe("—");
  });
});

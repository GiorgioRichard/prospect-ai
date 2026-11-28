import { describe, expect, it } from "vitest";
import { isActiveJob, percent } from "./jobs";

describe("helpers de jobs", () => {
  it("identifica jobs ativos", () => {
    expect(isActiveJob("QUEUED")).toBe(true);
    expect(isActiveJob("RUNNING")).toBe(true);
    expect(isActiveJob("PARTIAL")).toBe(false);
  });

  it("calcula percentual de cobertura", () => {
    expect(percent(1, 3)).toBe("33%");
    expect(percent(0, 0)).toBe("—");
  });
});

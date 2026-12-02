import { describe, expect, it } from "vitest";
import { leadEventSchema } from "./pipeline.js";
import { setLeadWorkTypesBodySchema } from "./work-types.js";

describe("contrato de tipo de trabalho", () => {
  it("aceita conjunto vazio, repõe acceptSuggestion e recusa repetidos, excesso e código fora do catálogo", () => {
    expect(setLeadWorkTypesBodySchema.parse({ workTypes: [], expected: ["SEO"] })).toEqual({
      workTypes: [],
      expected: ["SEO"],
      acceptSuggestion: false,
    });
    expect(setLeadWorkTypesBodySchema.safeParse({ workTypes: ["SEO", "SEO"], expected: [] }).success).toBe(false);
    expect(
      setLeadWorkTypesBodySchema.safeParse({ workTypes: ["SEO", "PRINT", "OTHER", "WEBSITE", "BRANDING", "SYSTEMS"], expected: [] })
        .success,
    ).toBe(false);
    expect(setLeadWorkTypesBodySchema.safeParse({ workTypes: ["TATTOO"], expected: [] }).success).toBe(false);
    expect(setLeadWorkTypesBodySchema.safeParse({ workTypes: [], expected: [], extra: 1 }).success).toBe(false);
  });

  it("evento WORK_TYPES_CHANGED no histórico", () => {
    const parsed = leadEventSchema.parse({
      id: "8f1c3a5e-2b4d-4c6e-9f80-1a2b3c4d5e6f",
      actorId: null,
      createdAt: "2026-12-01T10:00:00.000Z",
      type: "WORK_TYPES_CHANGED",
      payload: { from: [], to: ["PRINT"], acceptedSuggestion: true },
    });
    expect(parsed.type).toBe("WORK_TYPES_CHANGED");
  });
});

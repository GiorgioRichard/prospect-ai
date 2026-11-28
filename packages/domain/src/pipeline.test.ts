import { describe, expect, it } from "vitest";
import { PIPELINE_STAGES, checkStageChange, intentFromStage, isPipelineStage } from "./pipeline.js";

describe("mudança de etapa", () => {
  it("movimento livre: avança, pula, volta e reabre", () => {
    expect(checkStageChange("NEW", "CONTACTED", null, null)).toEqual({ ok: true });
    expect(checkStageChange("NEW", "NEGOTIATING", null, null)).toEqual({ ok: true });
    expect(checkStageChange("INTERESTED", "CONTACTED", null, null)).toEqual({ ok: true });
    expect(checkStageChange("LOST", "CONTACTED", null, "Retomou contato")).toEqual({ ok: true });
    expect(checkStageChange("WON", "NEGOTIATING", null, null)).toEqual({ ok: true });
  });
  it("mesma etapa não é mudança", () => {
    expect(checkStageChange("REPLIED", "REPLIED", null, null)).toEqual({ ok: false, reason: "SAME_STAGE" });
  });
  it("Perdido exige motivo; motivo só vale para Perdido; Outro exige nota", () => {
    expect(checkStageChange("CONTACTED", "LOST", null, null)).toEqual({ ok: false, reason: "LOST_REASON_REQUIRED" });
    expect(checkStageChange("CONTACTED", "LOST", "NO_RESPONSE", null)).toEqual({ ok: true });
    expect(checkStageChange("CONTACTED", "WON", "NO_BUDGET", null)).toEqual({ ok: false, reason: "LOST_REASON_NOT_ALLOWED" });
    expect(checkStageChange("CONTACTED", "LOST", "OTHER", "  ")).toEqual({ ok: false, reason: "NOTE_REQUIRED" });
    expect(checkStageChange("CONTACTED", "LOST", "OTHER", "Fechou a empresa")).toEqual({ ok: true });
  });
});

describe("intenção pela etapa", () => {
  it("só há interesse depois de interação registrada", () => {
    expect(PIPELINE_STAGES.map(intentFromStage)).toEqual([
      "NO_INTERACTION",
      "CONTACTED",
      "REPLIED",
      "INTERESTED",
      "INTERESTED",
      "INTERESTED",
      "CLIENT",
      "LOST",
    ]);
  });
  it("reconhece etapas válidas", () => {
    expect(isPipelineStage("WON")).toBe(true);
    expect(isPipelineStage("CLOSED")).toBe(false);
  });
});

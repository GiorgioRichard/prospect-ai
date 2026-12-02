import { describe, expect, it } from "vitest";
import { describeLeadEvent, timeInStage } from "./pipeline";

const me = "11111111-1111-4111-8111-111111111111";
const base = { id: "22222222-2222-4222-8222-222222222222", createdAt: "2026-11-28T12:00:00.000Z" };

describe("pipeline na interface", () => {
  it("tempo na etapa", () => {
    const now = new Date("2026-11-28T12:00:00Z");
    expect(timeInStage(new Date("2026-11-28T01:00:00Z"), now)).toBe("menos de 1 dia");
    expect(timeInStage(new Date("2026-11-27T11:00:00Z"), now)).toBe("1 dia");
    expect(timeInStage(new Date("2026-11-18T12:00:00Z"), now)).toBe("10 dias");
  });
  it("descreve eventos sem expor IDs", () => {
    expect(
      describeLeadEvent(
        { ...base, actorId: me, type: "STAGE_CHANGED", payload: { from: "NEW", to: "LOST", lostReason: "NO_BUDGET", note: null } },
        me,
      ).title,
    ).toBe("Você moveu de Novo para Perdido (Sem orçamento)");
    expect(describeLeadEvent({ ...base, actorId: "x", type: "NOTE", payload: { text: "Ligar dia 5" } }, me)).toEqual({
      title: "Outro membro anotou",
      detail: "Ligar dia 5",
    });
    expect(
      describeLeadEvent(
        { ...base, actorId: me, type: "WORK_TYPES_CHANGED", payload: { from: [], to: ["WEBSITE", "PRINT"], acceptedSuggestion: true } },
        me,
      ),
    ).toEqual({
      title: "Você aceitou a sugestão e mudou o tipo de trabalho",
      detail: "De: nenhum. Para: Site institucional, Impresso.",
    });
  });
});

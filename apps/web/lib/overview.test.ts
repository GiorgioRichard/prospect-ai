import { describe, expect, it } from "vitest";
import { dueLabel, overviewNumbers } from "./overview";

const column = (stage: string, count: number) => ({ stage, count, items: [] }) as never;

describe("visão geral", () => {
  it("soma as etapas a partir das contagens do pipeline", () => {
    const n = overviewNumbers({
      columns: [
        column("NEW", 10),
        column("CONTACTED", 4),
        column("REPLIED", 2),
        column("INTERESTED", 1),
        column("WON", 1),
        column("LOST", 3),
      ],
    });
    expect(n.total).toBe(21);
    expect(n.inProgress).toBe(7);
    expect(n.replied).toBe(4);
    expect(n.won).toBe(1);
    expect(n.lost).toBe(3);
    expect(n.funnel.map((f) => f.stage)).not.toContain("LOST");
    expect(n.funnel[0]).toMatchObject({ label: "Novo", count: 10, share: 1 });
    expect(n.funnel.find((f) => f.stage === "CONTACTED")?.share).toBe(0.4);
  });

  it("pipeline vazio não divide por zero", () => {
    const n = overviewNumbers({ columns: [] });
    expect(n.total).toBe(0);
    expect(n.funnel.every((f) => f.share === 0)).toBe(true);
  });

  it("rótulo do prazo", () => {
    const now = new Date("2026-11-29T15:00:00Z");
    expect(dueLabel(new Date("2026-11-28T10:00:00Z"), now)).toBe("Atrasado");
    expect(dueLabel(new Date("2026-11-29T09:00:00Z"), now)).toBe("Hoje");
    expect(dueLabel(new Date("2026-11-29T20:00:00Z"), now)).toBe("Hoje");
    expect(dueLabel(new Date("2026-11-30T09:00:00Z"), now)).toBe("Amanhã");
    expect(dueLabel(new Date("2026-12-02T09:00:00Z"), now)).toBe("em 3 dias");
  });
});

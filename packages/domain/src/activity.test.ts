import { describe, expect, it } from "vitest";
import { fillActivityWeeks, lastWeekStarts, weekOverWeek, weekStartUtc } from "./activity.js";

describe("atividade semanal", () => {
  it("semana começa na segunda-feira em UTC", () => {
    expect(weekStartUtc(new Date("2026-11-29T23:00:00Z")).toISOString()).toBe("2026-11-23T00:00:00.000Z"); // domingo
    expect(weekStartUtc(new Date("2026-11-30T00:00:00Z")).toISOString()).toBe("2026-11-30T00:00:00.000Z"); // segunda
  });

  it("lista as últimas semanas terminando na atual", () => {
    expect(lastWeekStarts(new Date("2026-11-29T12:00:00Z"), 3)).toEqual(["2026-11-09", "2026-11-16", "2026-11-23"]);
  });

  it("preenche semanas sem movimento com zero e ignora fora da janela", () => {
    const weeks = fillActivityWeeks(
      ["2026-11-16", "2026-11-23"],
      [
        { week: "2026-11-23", metric: "newLeads", n: 4 },
        { week: "2026-11-23", metric: "won", n: 1 },
        { week: "2026-10-05", metric: "newLeads", n: 9 },
      ],
    );
    expect(weeks).toEqual([
      { start: "2026-11-16", newLeads: 0, contacted: 0, replied: 0, won: 0 },
      { start: "2026-11-23", newLeads: 4, contacted: 0, replied: 0, won: 1 },
    ]);
  });

  it("variação semana a semana em números absolutos", () => {
    const weeks = [
      { newLeads: 5, contacted: 2, replied: 0, won: 0 },
      { newLeads: 3, contacted: 4, replied: 1, won: 0 },
    ];
    expect(weekOverWeek(weeks, "newLeads")).toEqual({ current: 3, previous: 5, delta: -2 });
    expect(weekOverWeek(weeks, "contacted").delta).toBe(2);
    expect(weekOverWeek([], "won")).toEqual({ current: 0, previous: 0, delta: 0 });
  });
});

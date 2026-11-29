/**
 * Atividade semanal da Visão geral. Semanas em UTC começando na segunda-feira (igual a
 * `date_trunc('week', …)` do PostgreSQL), da mais antiga para a atual.
 */
const DAY_MS = 24 * 60 * 60 * 1000;

export const ACTIVITY_METRICS = ["newLeads", "contacted", "replied", "won"] as const;
export type ActivityMetric = (typeof ACTIVITY_METRICS)[number];

export type ActivityCounts = Readonly<Record<ActivityMetric, number>>;

/** Segunda-feira 00:00 UTC da semana de `date`. */
export function weekStartUtc(date: Date): Date {
  const day = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  const weekday = (new Date(day).getUTCDay() + 6) % 7; // segunda = 0
  return new Date(day - weekday * DAY_MS);
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** As `count` últimas semanas (YYYY-MM-DD), terminando na semana de `now`. */
export function lastWeekStarts(now: Date, count: number): string[] {
  const current = weekStartUtc(now).getTime();
  return Array.from({ length: count }, (_, i) => iso(new Date(current - (count - 1 - i) * 7 * DAY_MS)));
}

/**
 * Junta as contagens vindas do banco (só semanas com movimento) na grade completa de semanas,
 * com zero onde não houve nada. Linhas fora da janela são ignoradas.
 */
export function fillActivityWeeks(
  starts: readonly string[],
  rows: ReadonlyArray<{ week: string; metric: ActivityMetric; n: number }>,
): Array<{ start: string } & ActivityCounts> {
  const byWeek = new Map(starts.map((s) => [s, { newLeads: 0, contacted: 0, replied: 0, won: 0 }]));
  for (const row of rows) {
    const bucket = byWeek.get(row.week);
    if (bucket) bucket[row.metric] += row.n;
  }
  return starts.map((start) => ({ start, ...(byWeek.get(start) as ActivityCounts) }));
}

/** Variação da semana atual sobre a anterior, em pontos absolutos (sem porcentagem enganosa com bases pequenas). */
export function weekOverWeek(
  weeks: ReadonlyArray<ActivityCounts>,
  metric: ActivityMetric,
): { current: number; previous: number; delta: number } {
  const current = weeks.at(-1)?.[metric] ?? 0;
  const previous = weeks.at(-2)?.[metric] ?? 0;
  return { current, previous, delta: current - previous };
}

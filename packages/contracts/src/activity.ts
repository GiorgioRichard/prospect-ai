import { z } from "zod";

/** GET /activity?weeks=N: semanas completas mais a atual (UTC, começando na segunda-feira). */
export const activityQuerySchema = z.object({
  weeks: z.coerce.number().int().min(2).max(26).default(8),
});

export const activityWeekSchema = z.object({
  /** Segunda-feira 00:00 UTC da semana (YYYY-MM-DD). */
  start: z.iso.date(),
  /** Leads criados na semana (busca, importação ou cadastro). */
  newLeads: z.number().int().min(0),
  /** Leads distintos que entraram em Contatado na semana. */
  contacted: z.number().int().min(0),
  /** Leads distintos que entraram em Respondeu na semana. */
  replied: z.number().int().min(0),
  /** Leads distintos que viraram Cliente na semana. */
  won: z.number().int().min(0),
});
export type ActivityWeek = z.infer<typeof activityWeekSchema>;

/** Da semana mais antiga para a atual (a última pode estar incompleta). */
export const activitySchema = z.object({ weeks: z.array(activityWeekSchema) });
export type Activity = z.infer<typeof activitySchema>;

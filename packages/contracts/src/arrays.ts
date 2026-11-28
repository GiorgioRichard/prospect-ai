import { z } from "zod";

/** Lista com ao menos um item e sem repetição. */
export function uniqueArray<T extends z.ZodType>(item: T, label: string) {
  return z
    .array(item)
    .min(1, `Selecione ao menos um item em ${label}`)
    .refine((values) => new Set(values).size === values.length, `Há itens repetidos em ${label}`);
}

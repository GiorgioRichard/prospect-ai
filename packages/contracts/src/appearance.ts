import { HEX_COLOR_PATTERN } from "@prospect-ai/domain";
import { z } from "zod";

/** Cor `#RRGGBB`, devolvida sempre em minúsculas. */
export const hexColorSchema = z
  .string()
  .regex(HEX_COLOR_PATTERN, "Use uma cor no formato #RRGGBB")
  .transform((v) => v.toLowerCase());

export const appearanceColorsSchema = z.strictObject({
  lightBackground: hexColorSchema,
  lightPrimary: hexColorSchema,
  darkBackground: hexColorSchema,
  darkPrimary: hexColorSchema,
  emailHeader: hexColorSchema,
  emailAccent: hexColorSchema,
});
export type AppearanceColorsBody = z.infer<typeof appearanceColorsSchema>;

/** PUT /v1/workspaces/:id/appearance — substitui todas as cores (contraste validado na API). */
export const updateAppearanceBodySchema = appearanceColorsSchema;
export type UpdateAppearanceBody = AppearanceColorsBody;

export const appearanceSchema = z.object({
  colors: appearanceColorsSchema,
  /** true quando o workspace nunca salvou cores e recebe o padrão do design system. */
  isDefault: z.boolean(),
  updatedAt: z.iso.datetime().nullable(),
});
export type Appearance = z.infer<typeof appearanceSchema>;

import { appearanceSchema, type Appearance } from "@prospect-ai/contracts";
import { DEFAULT_APPEARANCE, appearanceStylesheet } from "@prospect-ai/domain";
import { cache } from "react";
import { loadWorkspace } from "./workspace";

const FALLBACK: Appearance = {
  colors: { ...DEFAULT_APPEARANCE },
  isDefault: true,
  updatedAt: null,
};

/**
 * Cores do workspace (uma vez por request). Falha da API não derruba a página:
 * cai no padrão do design system, que já cumpre AA.
 */
export const loadAppearance = cache(async (workspaceId: string): Promise<Appearance> => {
  const { api } = await loadWorkspace(workspaceId);
  const result = await api.get(`/v1/workspaces/${workspaceId}/appearance`, appearanceSchema);
  return result.ok ? result.data : FALLBACK;
});

/** CSS das variáveis do workspace, ou null quando vale o padrão do globals.css. */
export function workspaceStylesheet(appearance: Appearance): string | null {
  return appearance.isDefault ? null : appearanceStylesheet(appearance.colors);
}

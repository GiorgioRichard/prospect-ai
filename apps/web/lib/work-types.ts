import {
  SERVICE_LABELS,
  WORK_TYPE_GROUPS,
  WORK_TYPE_GROUP_LABELS,
  WORK_TYPE_GROUP_OF,
  workTypesOfGroup,
  type ServiceCode,
  type WorkTypeGroup,
} from "@prospect-ai/domain";
import type { IconName } from "@/components/icons/icon";

/** Um ícone line-md por grupo de tipo de trabalho (docs/DESIGN-SYSTEM.md, E18). */
export const WORK_TYPE_GROUP_ICONS: Readonly<Record<WorkTypeGroup, IconName>> = {
  SITE: "workSite",
  SOCIAL: "workSocial",
  ONLINE_ADS: "workOnlineAds",
  BRANDING: "workBranding",
  PRINT: "workPrint",
  SOFTWARE: "workSoftware",
  OTHER: "workOther",
};

export function workTypeIcon(code: ServiceCode): IconName {
  return WORK_TYPE_GROUP_ICONS[WORK_TYPE_GROUP_OF[code]];
}

/** Opções agrupadas para filtros e formulários (rótulo do grupo + serviços na ordem do catálogo). */
export const WORK_TYPE_OPTION_GROUPS = WORK_TYPE_GROUPS.map((group) => ({
  group,
  label: WORK_TYPE_GROUP_LABELS[group],
  icon: WORK_TYPE_GROUP_ICONS[group],
  options: workTypesOfGroup(group).map((code) => ({ value: code, label: SERVICE_LABELS[code] })),
}));

/** "Site institucional, Impresso" ou "nenhum". */
export function workTypeListText(codes: readonly ServiceCode[]): string {
  return codes.length === 0 ? "nenhum" : codes.map((c) => SERVICE_LABELS[c]).join(", ");
}

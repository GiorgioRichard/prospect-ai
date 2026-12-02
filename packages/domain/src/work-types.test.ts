import { describe, expect, it } from "vitest";
import { SERVICE_CODES } from "./catalog.js";
import {
  WORK_TYPE_GROUPS,
  WORK_TYPE_GROUP_LABELS,
  WORK_TYPE_GROUP_OF,
  planWorkTypeChange,
  sameWorkTypes,
  sortWorkTypes,
  suggestWorkTypes,
  workTypesOfGroup,
} from "./work-types.js";

describe("tipos de trabalho", () => {
  it("todo serviço do catálogo tem grupo, e todo grupo tem rótulo e ao menos um serviço", () => {
    for (const code of SERVICE_CODES) expect(WORK_TYPE_GROUPS).toContain(WORK_TYPE_GROUP_OF[code]);
    for (const group of WORK_TYPE_GROUPS) {
      expect(WORK_TYPE_GROUP_LABELS[group]).toBeTruthy();
      expect(workTypesOfGroup(group).length).toBeGreaterThan(0);
    }
    expect(workTypesOfGroup("SITE")).toEqual(["WEBSITE", "LANDING_PAGE", "ECOMMERCE"]);
    expect(workTypesOfGroup("PRINT")).toEqual(["PRINT"]);
  });

  it("ordena pelo catálogo e compara conjuntos", () => {
    expect(sortWorkTypes(["OTHER", "WEBSITE", "OTHER", "SEO"])).toEqual(["WEBSITE", "SEO", "OTHER"]);
    expect(sameWorkTypes(["SEO", "WEBSITE"], ["WEBSITE", "SEO"])).toBe(true);
    expect(sameWorkTypes(["SEO"], ["SEO", "PRINT"])).toBe(false);
  });

  describe("sugestão", () => {
    const profiles = [
      { services: ["SOCIAL_MEDIA", "WEBSITE"] as const, niches: ["DENTISTRY"] as const, municipalityIds: [3550308] },
      { services: ["PRINT", "BRANDING", "SEO", "OTHER"] as const, niches: ["DENTISTRY"] as const, municipalityIds: [] },
      { services: ["MOBILE_APP"] as const, niches: ["GYMS"] as const, municipalityIds: [] },
    ];

    it("radar tem prioridade", () => {
      expect(suggestWorkTypes({ niche: "DENTISTRY", municipalityId: 3550308 }, "SEO", profiles)).toEqual({
        workTypes: ["SEO"],
        basis: "RADAR",
      });
    });

    it("sem radar, usa perfis do mesmo nicho e cidade, até 3 na ordem do catálogo", () => {
      expect(suggestWorkTypes({ niche: "DENTISTRY", municipalityId: 3550308 }, null, profiles)).toEqual({
        workTypes: ["WEBSITE", "SEO", "BRANDING"],
        basis: "PROFILE",
      });
    });

    it("cidade fora do perfil exclui o perfil; perfil sem cidades vale para todas", () => {
      expect(suggestWorkTypes({ niche: "DENTISTRY", municipalityId: 3304557 }, null, profiles).workTypes).toEqual([
        "SEO",
        "BRANDING",
        "PRINT",
      ]);
    });

    it("sem nicho ou sem perfil compatível não sugere", () => {
      expect(suggestWorkTypes({ niche: null, municipalityId: null }, null, profiles)).toEqual({ workTypes: [], basis: null });
      expect(suggestWorkTypes({ niche: "LAW", municipalityId: null }, null, profiles)).toEqual({ workTypes: [], basis: null });
    });
  });

  it("mudança preserva os mantidos e marca origem dos novos", () => {
    const current = [
      { workType: "WEBSITE" as const, origin: "MANUAL" as const, setBy: "u1" },
      { workType: "SEO" as const, origin: "SUGGESTED" as const, setBy: "u2" },
    ];
    expect(planWorkTypeChange(current, ["WEBSITE", "PRINT", "SOCIAL_MEDIA"], ["PRINT"])).toEqual({
      remove: ["SEO"],
      add: [
        { workType: "SOCIAL_MEDIA", origin: "MANUAL" },
        { workType: "PRINT", origin: "SUGGESTED" },
      ],
    });
    expect(planWorkTypeChange(current, [], [])).toEqual({ remove: ["WEBSITE", "SEO"], add: [] });
  });
});

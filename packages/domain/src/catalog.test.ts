import { describe, expect, it } from "vitest";
import {
  NICHES,
  NICHE_CODES,
  SERVICE_CODES,
  SERVICE_LABELS,
  canManageProfiles,
  normalizeSearchText,
} from "./catalog.js";

describe("catálogos do perfil comercial", () => {
  it("códigos únicos e todos com rótulo", () => {
    expect(new Set(SERVICE_CODES).size).toBe(SERVICE_CODES.length);
    expect(new Set(NICHE_CODES).size).toBe(NICHE_CODES.length);
    for (const code of SERVICE_CODES) expect(SERVICE_LABELS[code]).toBeTruthy();
    for (const code of NICHE_CODES) expect(NICHES[code].label).toBeTruthy();
  });

  it("todo nicho tem ao menos uma tag OSM válida e sem repetição", () => {
    for (const code of NICHE_CODES) {
      const tags = NICHES[code].osmTags;
      expect(tags.length).toBeGreaterThan(0);
      const keys = tags.map((t) => `${t.key}=${t.value}`);
      expect(new Set(keys).size).toBe(keys.length);
      for (const t of tags) expect(`${t.key}=${t.value}`).toMatch(/^[a-z_]+=[a-z_]+$/);
    }
  });

  it("apenas OWNER e ADMIN gerenciam perfis", () => {
    expect(["OWNER", "ADMIN", "MEMBER", "VIEWER"].map((r) => canManageProfiles(r as "OWNER"))).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });

  it("normaliza texto de busca", () => {
    expect(normalizeSearchText("  São   PAULO ")).toBe("sao paulo");
    expect(normalizeSearchText("Mogi-Guaçu")).toBe("mogi-guacu");
  });
});

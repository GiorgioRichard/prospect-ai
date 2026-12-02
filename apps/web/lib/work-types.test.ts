import { SERVICE_CODES, WORK_TYPE_GROUPS } from "@prospect-ai/domain";
import { describe, expect, it } from "vitest";
import { LINE_MD_ICONS } from "../components/icons/line-md-data";
import { WORK_TYPE_GROUP_ICONS, WORK_TYPE_OPTION_GROUPS, workTypeIcon, workTypeListText } from "./work-types";

describe("tipos de trabalho na interface", () => {
  it("cada grupo tem ícone próprio, gerado e sem máscara/id (repete na página sem id duplicado)", () => {
    const icons = WORK_TYPE_GROUPS.map((g) => WORK_TYPE_GROUP_ICONS[g]);
    expect(new Set(icons).size).toBe(icons.length);
    for (const name of icons) {
      expect(LINE_MD_ICONS[name]).toBeTruthy();
      expect(LINE_MD_ICONS[name]).not.toMatch(/\sid=|mask/);
    }
  });

  it("todo serviço aparece uma vez nas opções agrupadas e tem ícone", () => {
    const values = WORK_TYPE_OPTION_GROUPS.flatMap((g) => g.options.map((o) => o.value));
    expect([...values].sort()).toEqual([...SERVICE_CODES].sort());
    expect(workTypeIcon("LANDING_PAGE")).toBe("workSite");
    expect(workTypeIcon("PRINT")).toBe("workPrint");
  });

  it("texto da lista", () => {
    expect(workTypeListText([])).toBe("nenhum");
    expect(workTypeListText(["SEO", "OTHER"])).toBe("SEO, Outro");
  });
});

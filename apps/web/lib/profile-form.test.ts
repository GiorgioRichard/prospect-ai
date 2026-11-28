import { createProfileBodySchema } from "@prospect-ai/contracts";
import { describe, expect, it } from "vitest";
import { describeProfileIssues, readProfileForm } from "./profile-form";

function form(entries: [string, string][]) {
  const data = new FormData();
  for (const [k, v] of entries) data.append(k, v);
  return data;
}

describe("formulário de perfil", () => {
  it("lê campos múltiplos e converte cidades para número", () => {
    const body = readProfileForm(
      form([
        ["name", "Sites"],
        ["services", "WEBSITE"],
        ["services", "SEO"],
        ["niches", "LAW"],
        ["municipalityIds", "3509502"],
        ["municipalityIds", "3550308"],
      ]),
    );
    expect(body).toEqual({
      name: "Sites",
      services: ["WEBSITE", "SEO"],
      niches: ["LAW"],
      municipalityIds: [3509502, 3550308],
    });
    expect(createProfileBodySchema.safeParse(body).success).toBe(true);
  });

  it("formulário vazio falha na validação com mensagem por campo", () => {
    const parsed = createProfileBodySchema.safeParse(readProfileForm(form([])));
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(describeProfileIssues(parsed.error.issues)).toBe(
        "Revise: nome (1 a 100 caracteres), ao menos um serviço, ao menos um nicho, ao menos uma cidade.",
      );
    }
  });
});

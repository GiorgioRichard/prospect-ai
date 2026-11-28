import { describe, expect, it } from "vitest";
import { createProfileBodySchema, municipalitySearchQuerySchema, updateProfileBodySchema } from "./profiles.js";

const valid = {
  name: "Sites para clínicas",
  services: ["WEBSITE", "SEO"],
  niches: ["MEDICAL_CLINICS"],
  municipalityIds: [3509502],
};

describe("contratos de perfil comercial", () => {
  it("aceita perfil válido e normaliza o nome", () => {
    expect(createProfileBodySchema.parse({ ...valid, name: "  Sites  " }).name).toBe("Sites");
  });

  it("rejeita listas vazias, itens repetidos, códigos fora do catálogo e campos extras", () => {
    expect(createProfileBodySchema.safeParse({ ...valid, services: [] }).success).toBe(false);
    expect(createProfileBodySchema.safeParse({ ...valid, niches: ["LAW", "LAW"] }).success).toBe(false);
    expect(createProfileBodySchema.safeParse({ ...valid, services: ["TATTOO"] }).success).toBe(false);
    expect(createProfileBodySchema.safeParse({ ...valid, municipalityIds: [12] }).success).toBe(false);
    expect(createProfileBodySchema.safeParse({ ...valid, organizationId: "x" }).success).toBe(false);
  });

  it("não impõe limite de quantidade de cidades", () => {
    const ids = Array.from({ length: 300 }, (_, i) => 3500000 + i);
    expect(createProfileBodySchema.safeParse({ ...valid, municipalityIds: ids }).success).toBe(true);
  });

  it("atualização exige versão e ao menos um campo", () => {
    expect(updateProfileBodySchema.safeParse({ expectedVersion: 0 }).success).toBe(false);
    expect(updateProfileBodySchema.safeParse({ name: "x" }).success).toBe(false);
    expect(updateProfileBodySchema.safeParse({ expectedVersion: 2, name: "x" }).success).toBe(true);
  });

  it("busca de municípios: mínimo de 2 caracteres e UF em maiúsculas", () => {
    expect(municipalitySearchQuerySchema.safeParse({ query: "c" }).success).toBe(false);
    expect(municipalitySearchQuerySchema.parse({ query: "camp", uf: "sp" })).toEqual({
      query: "camp",
      uf: "SP",
      limit: 10,
    });
  });
});

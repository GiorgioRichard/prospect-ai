import { describe, expect, it } from "vitest";
import {
  normalizeBrazilianPhone,
  normalizeCnpj,
  normalizeCompanyName,
  normalizeEmail,
  normalizeWebsite,
} from "./normalize.js";

describe("normalizeWebsite", () => {
  it.each([
    ["https://www.Clinica.com.br/contato", "clinica.com.br"],
    ["clinica.com.br", "clinica.com.br"],
    ["http://sub.exemplo.com.br; https://outro.com", "sub.exemplo.com.br"],
  ])("%s -> %s", (raw, domain) => {
    expect(normalizeWebsite(raw)?.domain).toBe(domain);
  });

  it.each(["", "javascript:alert(1)", "ftp://x.com", "localhost", "https://user:pw@x.com"])("rejeita %j", (raw) => {
    expect(normalizeWebsite(raw)).toBeNull();
  });
});

describe("normalizeBrazilianPhone", () => {
  it.each([
    ["(19) 3234-5678", "+551932345678"],
    ["+55 19 99876-5432", "+5519998765432"],
    ["019 3234 5678", "+551932345678"],
    ["0055 11 3333 4444", "+551133334444"],
    ["abc; +55 11 98765-4321", "+5511987654321"],
  ])("%s -> %s", (raw, phone) => {
    expect(normalizeBrazilianPhone(raw)).toBe(phone);
  });

  it.each(["123", "(01) 3234-5678", "(19) 8234-56789", ""])("rejeita %j", (raw) => {
    expect(normalizeBrazilianPhone(raw)).toBeNull();
  });
});

describe("outros normalizadores", () => {
  it("e-mail", () => {
    expect(normalizeEmail(" Contato@Clinica.com.br ")).toBe("contato@clinica.com.br");
    expect(normalizeEmail("sem-arroba")).toBeNull();
  });

  it("nome de empresa", () => {
    expect(normalizeCompanyName("Clínica São José LTDA.")).toBe("clinica sao jose");
    expect(normalizeCompanyName("Odonto & Cia")).toBe("odonto");
  });

  it("CNPJ valida dígitos verificadores", () => {
    expect(normalizeCnpj("11.222.333/0001-81")).toBe("11222333000181");
    expect(normalizeCnpj("11.222.333/0001-82")).toBeNull();
    expect(normalizeCnpj("00000000000000")).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { checkPassword, requiresMfa } from "./account.js";

describe("checkPassword", () => {
  it("aceita senha longa e pouco previsível", () => {
    expect(checkPassword("cavalo-bateria-grampo", "ana@example.test")).toEqual([]);
  });

  it("recusa senha curta, comum, repetitiva ou com o e-mail", () => {
    expect(checkPassword("curta1!", null)).toContain("TOO_SHORT");
    expect(checkPassword("Password1234", null)).toContain("COMMON");
    expect(checkPassword("abababababab", null)).toContain("REPETITIVE");
    expect(checkPassword("zzzzzzzzzzzzzz", null)).toContain("REPETITIVE");
    expect(checkPassword("minha-ana.souza-2026", "ana.souza@example.test")).toContain("CONTAINS_EMAIL");
  });

  it("conta caracteres para o mínimo e bytes para o máximo do bcrypt", () => {
    expect(checkPassword("ááááá-éééé-1", null)).not.toContain("TOO_SHORT");
    expect(checkPassword("ã".repeat(40), null)).toContain("TOO_LONG");
    expect(checkPassword("a1".repeat(36) + "x", null)).toContain("TOO_LONG");
  });

  it("e-mail com parte local curta não bloqueia a senha", () => {
    expect(checkPassword("joaquim-e-o-mar-azul", "jo@example.test")).toEqual([]);
  });
});

describe("requiresMfa", () => {
  it("só OWNER e ADMIN", () => {
    expect(requiresMfa("OWNER")).toBe(true);
    expect(requiresMfa("ADMIN")).toBe(true);
    expect(requiresMfa("MEMBER")).toBe(false);
    expect(requiresMfa("VIEWER")).toBe(false);
  });
});

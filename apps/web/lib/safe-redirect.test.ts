import { describe, expect, it } from "vitest";
import { safeNextPath } from "./safe-redirect";

describe("safeNextPath", () => {
  it("aceita caminhos internos com query e hash", () => {
    expect(safeNextPath("/w/abc/settings/members?x=1#y")).toBe("/w/abc/settings/members?x=1#y");
  });

  it.each([
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "javascript:alert(1)",
    "/foo\nbar",
    "",
    "w/sem-barra",
  ])("rejeita %j", (value) => {
    expect(safeNextPath(value)).toBe("/");
  });

  it("rejeita tipos inesperados e textos longos", () => {
    expect(safeNextPath(null)).toBe("/");
    expect(safeNextPath(42)).toBe("/");
    expect(safeNextPath(`/${"a".repeat(600)}`)).toBe("/");
  });

  it("normaliza caminhos com ponto-ponto sem sair da origem", () => {
    expect(safeNextPath("/a/../../b")).toBe("/b");
  });
});

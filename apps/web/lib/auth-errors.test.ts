import { describe, expect, it } from "vitest";
import { mfaErrorMessage, passwordErrorMessage } from "./auth-errors";

describe("passwordErrorMessage", () => {
  it("explica senha vazada, repetida e limite de tentativas", () => {
    expect(passwordErrorMessage({ code: "weak_password", reasons: ["pwned"] })).toMatch(/vazamentos/);
    expect(passwordErrorMessage({ code: "weak_password", reasons: ["length"] })).toMatch(/política/);
    expect(passwordErrorMessage({ code: "same_password" })).toMatch(/diferente/);
    expect(passwordErrorMessage({ status: 429 })).toMatch(/Muitas tentativas/);
  });

  it("erro desconhecido vira mensagem genérica", () => {
    expect(passwordErrorMessage({ code: "user_already_exists" })).toMatch(/Não foi possível/);
  });
});

describe("mfaErrorMessage", () => {
  it("código errado ou vencido", () => {
    expect(mfaErrorMessage({ code: "mfa_verification_failed", status: 422 })).toMatch(/Código inválido/);
    expect(mfaErrorMessage({ status: 500 })).toMatch(/Não foi possível/);
  });
});

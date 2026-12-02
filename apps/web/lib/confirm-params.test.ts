import { describe, expect, it } from "vitest";
import { parseConfirmParams } from "./confirm-params";

const HASH = "pkce_0123456789abcdef0123456789abcdef";

describe("parseConfirmParams", () => {
  it("aceita token_hash e tipo de magic link", () => {
    expect(parseConfirmParams(new URLSearchParams({ token_hash: HASH, type: "email" }))).toEqual({
      tokenHash: HASH,
      type: "email",
    });
    expect(parseConfirmParams(new URLSearchParams({ token_hash: HASH, type: "magiclink" }))?.type).toBe("magiclink");
  });

  it("aceita confirmação de cadastro, recuperação e troca de e-mail (E19)", () => {
    for (const type of ["signup", "recovery", "email_change"]) {
      expect(parseConfirmParams(new URLSearchParams({ token_hash: HASH, type }))?.type).toBe(type);
    }
  });

  it.each([
    {},
    { token_hash: HASH },
    { type: "email" },
    { token_hash: HASH, type: "invite" },
    { token_hash: "curto", type: "email" },
    { token_hash: `${HASH}<script>`, type: "email" },
  ])("rejeita %j", (params) => {
    expect(parseConfirmParams(new URLSearchParams(params as Record<string, string>))).toBeNull();
  });
});

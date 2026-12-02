import { describe, expect, it } from "vitest";
import { createSupabaseAccountStatus } from "./account-status.js";
import type { HttpError } from "./http-error.js";

const ISSUER = "https://ref.supabase.example/auth/v1";

function fakeFetch(status: number, body: unknown, seen: { url?: string; headers?: RequestInit["headers"] } = {}): typeof fetch {
  return (input, init) => {
    seen.url = String(input);
    seen.headers = init?.headers;
    return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
  };
}

describe("createSupabaseAccountStatus", () => {
  it("consulta /user com o token do usuário e a chave publicável", async () => {
    const seen: { url?: string; headers?: RequestInit["headers"] } = {};
    const lookup = createSupabaseAccountStatus(ISSUER, "sb_publishable_x", fakeFetch(200, { email: "Ana@Example.test", email_confirmed_at: "2026-12-01T00:00:00Z" }, seen));
    expect(await lookup("tok")).toEqual({ email: "ana@example.test", emailConfirmed: true });
    expect(seen.url).toBe(`${ISSUER}/user`);
    expect(seen.headers).toMatchObject({ Authorization: "Bearer tok", apikey: "sb_publishable_x" });
  });

  it("e-mail sem confirmação", async () => {
    const lookup = createSupabaseAccountStatus(ISSUER, "k", fakeFetch(200, { email: "a@b.test", email_confirmed_at: null }));
    expect(await lookup("tok")).toEqual({ email: "a@b.test", emailConfirmed: false });
  });

  it("401 vira UNAUTHENTICATED; 5xx, rede e resposta estranha viram PROVIDER_UNAVAILABLE", async () => {
    const code = async (f: typeof fetch) =>
      createSupabaseAccountStatus(ISSUER, "k", f)("tok").catch((err: unknown) => (err as HttpError).code);
    expect(await code(fakeFetch(401, {}))).toBe("UNAUTHENTICATED");
    expect(await code(fakeFetch(500, {}))).toBe("PROVIDER_UNAVAILABLE");
    expect(await code(fakeFetch(200, "texto"))).toBe("PROVIDER_UNAVAILABLE");
    expect(await code(() => Promise.reject(new Error("rede")))).toBe("PROVIDER_UNAVAILABLE");
  });
});

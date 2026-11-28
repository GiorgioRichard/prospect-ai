import { workspaceSchema } from "@prospect-ai/contracts";
import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "./api-client";

const WORKSPACE = {
  id: "3f1c2b6e-8a4d-4c1e-9b7a-2d5e6f708192",
  name: "Agência",
  role: "OWNER",
  createdAt: "2026-11-28T00:00:00.000Z",
};

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function clientWith(fetchImpl: typeof fetch) {
  return createApiClient({ baseUrl: "http://api.test", accessToken: "token-123", fetchImpl });
}

describe("createApiClient", () => {
  it("envia Bearer token e corpo JSON; valida a resposta", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(201, WORKSPACE));
    const result = await clientWith(fetchImpl).post("/v1/workspaces", workspaceSchema, { name: "Agência" });

    expect(result).toEqual({ ok: true, data: WORKSPACE });
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(String(url)).toBe("http://api.test/v1/workspaces");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toMatchObject({ Authorization: "Bearer token-123", "Content-Type": "application/json" });
    expect(init?.body).toBe(JSON.stringify({ name: "Agência" }));
    expect(init?.cache).toBe("no-store");
  });

  it("repassa o envelope de erro da API", async () => {
    const error = { code: "FORBIDDEN", message: "Papel insuficiente", requestId: WORKSPACE.id };
    const result = await clientWith(vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(403, error))).get(
      "/v1/workspaces/x",
      workspaceSchema,
    );
    expect(result).toEqual({ ok: false, status: 403, error });
  });

  it("falha de rede vira 503 PROVIDER_UNAVAILABLE", async () => {
    const result = await clientWith(vi.fn<typeof fetch>().mockRejectedValue(new TypeError("fetch failed"))).get(
      "/v1/workspaces",
      workspaceSchema,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(503);
      expect(result.error.code).toBe("PROVIDER_UNAVAILABLE");
    }
  });

  it("resposta fora do contrato não é aceita", async () => {
    const result = await clientWith(vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(200, { id: 1 }))).get(
      "/v1/workspaces/x",
      workspaceSchema,
    );
    expect(result.ok).toBe(false);
  });

  it("erro sem envelope válido vira INTERNAL com status original", async () => {
    const result = await clientWith(
      vi.fn<typeof fetch>().mockResolvedValue(new Response("<html>bad gateway</html>", { status: 502 })),
    ).get("/v1/workspaces", workspaceSchema);
    expect(result).toMatchObject({ ok: false, status: 502, error: { code: "INTERNAL" } });
  });

  it("DELETE com 204 retorna ok", async () => {
    const result = await clientWith(vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }))).delete(
      "/v1/workspaces/x/members/y",
    );
    expect(result).toEqual({ ok: true, data: null });
  });
});

import { apiErrorSchema, type ApiError } from "@prospect-ai/contracts";
import type { z } from "zod";

export type ApiResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly status: number; readonly error: ApiError };

export interface ApiClientOptions {
  readonly baseUrl: string;
  readonly accessToken: string;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

function localError(status: number, code: ApiError["code"], message: string): ApiResult<never> {
  return { ok: false, status, error: { code, message, requestId: crypto.randomUUID() } };
}

/**
 * Cliente da API Express usado apenas no servidor do Next.
 * Repassa o JWT do usuário; a API valida o token de forma independente.
 */
export function createApiClient(options: ApiClientOptions) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 10_000;

  async function request<T>(
    method: Method,
    path: string,
    schema: z.ZodType<T> | null,
    body?: unknown,
    extraHeaders: Record<string, string> = {},
  ) {
    let res: Response;
    try {
      res = await fetchImpl(new URL(path, options.baseUrl), {
        method,
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${options.accessToken}`,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          ...extraHeaders,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      return localError(503, "PROVIDER_UNAVAILABLE", "Serviço indisponível. Tente novamente em instantes.");
    }

    if (!res.ok) {
      const parsed = apiErrorSchema.safeParse(await res.json().catch(() => null));
      return parsed.success
        ? ({ ok: false, status: res.status, error: parsed.data } as const)
        : localError(res.status, "INTERNAL", "Resposta inesperada do servidor.");
    }

    if (schema === null || res.status === 204) return { ok: true, data: null } as ApiResult<T>;
    const parsed = schema.safeParse(await res.json().catch(() => undefined));
    return parsed.success
      ? ({ ok: true, data: parsed.data } as const)
      : localError(502, "INTERNAL", "Resposta inesperada do servidor.");
  }

  return {
    get: <T>(path: string, schema: z.ZodType<T>) => request("GET", path, schema),
    post: <T>(path: string, schema: z.ZodType<T>, body: unknown, headers?: Record<string, string>) =>
      request("POST", path, schema, body, headers),
    patch: <T>(path: string, schema: z.ZodType<T>, body: unknown) => request("PATCH", path, schema, body),
    put: <T>(path: string, schema: z.ZodType<T>, body: unknown) => request("PUT", path, schema, body),
    delete: (path: string) => request<null>("DELETE", path, null),
    /** Envio multipart (upload de arquivo). */
    postForm: async <T>(path: string, schema: z.ZodType<T>, form: FormData, headers: Record<string, string> = {}) => {
      let res: Response;
      try {
        res = await fetchImpl(new URL(path, options.baseUrl), {
          method: "POST",
          headers: { Accept: "application/json", Authorization: `Bearer ${options.accessToken}`, ...headers },
          body: form,
          cache: "no-store",
          signal: AbortSignal.timeout(60_000),
        });
      } catch {
        return localError(503, "PROVIDER_UNAVAILABLE", "Serviço indisponível. Tente novamente em instantes.");
      }
      const body: unknown = await res.json().catch(() => null);
      if (!res.ok) {
        const parsed = apiErrorSchema.safeParse(body);
        return parsed.success
          ? ({ ok: false, status: res.status, error: parsed.data } as const)
          : localError(res.status, "INTERNAL", "Resposta inesperada do servidor.");
      }
      const parsed = schema.safeParse(body);
      return parsed.success ? ({ ok: true, data: parsed.data } as const) : localError(502, "INTERNAL", "Resposta inesperada do servidor.");
    },
    /** Resposta bruta (ex.: download de CSV), para repassar ao navegador. */
    raw: (path: string) =>
      fetchImpl(new URL(path, options.baseUrl), {
        headers: { Authorization: `Bearer ${options.accessToken}` },
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      }),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

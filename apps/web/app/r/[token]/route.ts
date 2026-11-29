import { NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";

/** Formato do token (43 caracteres base64url); outro formato nem chega à API. */
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

const PRIVATE_HEADERS = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
} as const;

const UNAVAILABLE = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Relatório indisponível</title>
<style>body{font-family:system-ui,sans-serif;margin:0;padding:48px 16px;background:#f5f7fa;color:#1f2933}main{max-width:32rem;margin:0 auto}</style>
</head><body><main><h1>Relatório indisponível</h1><p>Este link expirou, foi revogado ou não existe. Peça um novo link a quem enviou o relatório.</p></main></body></html>`;

/**
 * Link público do diagnóstico (ADR-010): sem login, sem cookies, sem URL de storage.
 * Busca o PDF na rota pública da API; token inválido, expirado ou revogado dá a mesma página neutra.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (TOKEN_RE.test(token)) {
    const res = await fetch(new URL(`/public/reports/${token}`, getServerEnv().API_URL), {
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    if (res?.ok) {
      return new NextResponse(await res.arrayBuffer(), {
        headers: {
          ...PRIVATE_HEADERS,
          "Content-Type": "application/pdf",
          "Content-Disposition": res.headers.get("content-disposition") ?? 'inline; filename="diagnostico.pdf"',
        },
      });
    }
  }
  return new NextResponse(UNAVAILABLE, { status: 404, headers: { ...PRIVATE_HEADERS, "Content-Type": "text/html; charset=utf-8" } });
}

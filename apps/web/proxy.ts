import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { buildContentSecurityPolicy, createNonce } from "./lib/csp";
import { getServerEnv } from "./lib/env";
import { SESSION_COOKIE_OPTIONS } from "./lib/supabase/cookie-options";

const PUBLIC_PATHS = new Set(["/login", "/auth/callback", "/auth/confirm"]);

/**
 * Para toda página: gera nonce/CSP e renova a sessão Supabase nos cookies.
 * O redirecionamento aqui é otimista; cada página volta a verificar a sessão (lib/session.ts).
 */
export async function proxy(request: NextRequest) {
  const nonce = createNonce();
  const csp = buildContentSecurityPolicy(nonce, process.env.NODE_ENV === "development");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  let response = NextResponse.next({ request: { headers: requestHeaders } });

  // Link público do diagnóstico (/r/<token>): sem sessão nem cookies (ADR-010).
  if (request.nextUrl.pathname.startsWith("/r/")) {
    const publicResponse = NextResponse.next({ request: { headers: requestHeaders } });
    publicResponse.headers.set("Content-Security-Policy", csp);
    publicResponse.headers.set("Referrer-Policy", "no-referrer");
    publicResponse.headers.set("X-Robots-Tag", "noindex, nofollow");
    return publicResponse;
  }

  const env = getServerEnv();
  const supabase = createServerClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
    cookieOptions: SESSION_COOKIE_OPTIONS,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet) => {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        requestHeaders.set("cookie", request.cookies.toString());
        response = NextResponse.next({ request: { headers: requestHeaders } });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
      },
    },
  });

  // getClaims valida a assinatura do JWT (JWKS) e renova a sessão quando necessário.
  const { data } = await supabase.auth.getClaims();
  const isAuthenticated = typeof data?.claims?.sub === "string";
  const { pathname, search } = request.nextUrl;

  let redirectTo: URL | null = null;
  if (!isAuthenticated && !PUBLIC_PATHS.has(pathname)) {
    redirectTo = new URL("/login", request.url);
    if (pathname !== "/") redirectTo.searchParams.set("next", `${pathname}${search}`);
  } else if (isAuthenticated && pathname === "/login") {
    redirectTo = new URL("/", request.url);
  }

  if (redirectTo) {
    const redirect = NextResponse.redirect(redirectTo);
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    redirect.headers.set("Content-Security-Policy", csp);
    return redirect;
  }

  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      // Rotas internas do Next (estáticos, imagens, HMR) não passam pelo proxy de sessão/CSP.
      source: "/((?!_next/|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};

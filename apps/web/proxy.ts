import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { buildContentSecurityPolicy, createNonce } from "./lib/csp";
import { getServerEnv } from "./lib/env";
import { SESSION_COOKIE_OPTIONS } from "./lib/supabase/cookie-options";

const PUBLIC_PATHS = new Set(["/login", "/login/recuperar", "/auth/callback", "/auth/confirm"]);
/** Página do desafio 2FA: exige sessão, mas é a única liberada enquanto a sessão está em AAL1. */
const MFA_CHALLENGE_PATH = "/login/2fa";

/** Convite (/convite/<token>) abre com ou sem sessão: a página decide o que mostrar. */
function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.has(pathname) || pathname.startsWith("/convite/");
}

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

  // ADR-014: quem tem fator TOTP verificado e entrou só com senha/link (AAL1) passa pelo desafio.
  let mfaPending = false;
  if (isAuthenticated && !pathname.startsWith("/auth/")) {
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    mfaPending = aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2";
  }

  let redirectTo: URL | null = null;
  if (!isAuthenticated && !isPublicPath(pathname)) {
    redirectTo = new URL("/login", request.url);
    if (pathname !== "/" && pathname !== MFA_CHALLENGE_PATH) {
      redirectTo.searchParams.set("next", `${pathname}${search}`);
    }
  } else if (mfaPending && pathname !== MFA_CHALLENGE_PATH && !pathname.startsWith("/auth/")) {
    redirectTo = new URL(MFA_CHALLENGE_PATH, request.url);
    if (pathname !== "/" && pathname !== "/login") redirectTo.searchParams.set("next", `${pathname}${search}`);
  } else if (isAuthenticated && !mfaPending && (pathname === "/login" || pathname === MFA_CHALLENGE_PATH)) {
    redirectTo = new URL("/", request.url);
  }

  if (redirectTo) {
    const redirect = NextResponse.redirect(redirectTo);
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    redirect.headers.set("Content-Security-Policy", csp);
    return redirect;
  }

  response.headers.set("Content-Security-Policy", csp);
  // O token do convite está no caminho: não vaza por Referer nem é indexado (como /r/, ADR-010).
  if (pathname.startsWith("/convite/")) {
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }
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

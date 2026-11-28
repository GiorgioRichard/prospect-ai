import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { NEXT_PATH_COOKIE, NEXT_PATH_COOKIE_PATH } from "@/lib/auth-cookies";
import { safeNextPath } from "@/lib/safe-redirect";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Fluxo PKCE (link aberto no mesmo navegador). O caminho principal é /auth/confirm (token_hash);
 * esta rota fica para compatibilidade com o template padrão do Supabase.
 */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const cookieStore = await cookies();
  const next = safeNextPath(cookieStore.get(NEXT_PATH_COOKIE)?.value);
  cookieStore.delete({ name: NEXT_PATH_COOKIE, path: NEXT_PATH_COOKIE_PATH });

  if (code) {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, request.url));
    console.error("[web] falha ao trocar código de login", error.name, error.status);
  }

  return NextResponse.redirect(new URL("/login?error=link", request.url));
}

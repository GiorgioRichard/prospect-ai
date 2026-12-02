import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { NEXT_PATH_COOKIE } from "@/lib/auth-cookies";
import { parseConfirmParams } from "@/lib/confirm-params";
import { safeNextPath } from "@/lib/safe-redirect";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Links do e-mail via token_hash (templates do Supabase apontam para cá): link mágico,
 * confirmação de cadastro, recuperação de senha e troca de e-mail (docs/SUPABASE-AUTH-SETUP.md).
 * Diferente do PKCE, funciona mesmo que o link seja aberto em outro navegador;
 * o token é de uso único e expira rápido.
 */
export async function GET(request: NextRequest) {
  const params = parseConfirmParams(request.nextUrl.searchParams);
  const cookieStore = await cookies();
  const next = safeNextPath(cookieStore.get(NEXT_PATH_COOKIE)?.value);
  cookieStore.delete({ name: NEXT_PATH_COOKIE, path: "/auth" });

  if (params) {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.verifyOtp({ token_hash: params.tokenHash, type: params.type });
    // Recuperação de senha: a sessão vale só para definir a senha nova em Minha conta.
    const destination = params.type === "recovery" ? "/conta?recuperacao=1" : next;
    if (!error) return NextResponse.redirect(new URL(destination, request.url));
    console.error("[web] falha ao validar link de login", error.name, error.status);
  }

  return NextResponse.redirect(new URL("/login?error=link", request.url));
}

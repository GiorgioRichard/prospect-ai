"use server";

import { cookies } from "next/headers";
import { z } from "zod";
import type { FormStatus } from "@/components/ui";
import { NEXT_PATH_COOKIE, NEXT_PATH_COOKIE_PATH } from "@/lib/auth-cookies";
import { getServerEnv } from "@/lib/env";
import { safeNextPath } from "@/lib/safe-redirect";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const emailSchema = z.email().max(254);

/**
 * Envia o magic link. A resposta é a mesma para qualquer e-mail válido (evita enumeração).
 * O destino pós-login fica num cookie httpOnly de curta duração, não na URL de callback.
 */
export async function requestMagicLink(_prev: FormStatus, formData: FormData): Promise<FormStatus> {
  const email = emailSchema.safeParse(String(formData.get("email") ?? "").trim().toLowerCase());
  if (!email.success) return { status: "error", message: "Informe um e-mail válido." };

  const cookieStore = await cookies();
  cookieStore.set(NEXT_PATH_COOKIE, safeNextPath(formData.get("next")), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: NEXT_PATH_COOKIE_PATH,
    maxAge: 60 * 15,
  });

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: email.data,
    options: {
      emailRedirectTo: `${getServerEnv().APP_URL}/auth/callback`,
      shouldCreateUser: true,
    },
  });

  if (error?.status === 429) {
    return { status: "error", message: "Muitas tentativas. Aguarde alguns minutos e tente de novo." };
  }
  if (error) {
    console.error("[web] falha ao solicitar magic link", error.name, error.status);
    return { status: "error", message: "Não foi possível enviar o link agora. Tente novamente." };
  }
  return {
    status: "success",
    message: "Se o e-mail for válido, você receberá um link de acesso. Abra-o neste mesmo navegador.",
  };
}

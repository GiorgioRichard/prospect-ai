"use server";

import { redirect } from "next/navigation";
import type { FormStatus } from "@/components/ui";
import { AUTH_LIMITS, TOO_MANY_ATTEMPTS, allowAttempt } from "@/lib/attempt-limiter";
import { GENERIC_AUTH_ERROR, LOGIN_FAILED, isRateLimited } from "@/lib/auth-errors";
import { emailInputSchema, passwordInputSchema, rememberNextPath, requestIp } from "@/lib/auth-flow";
import { getServerEnv } from "@/lib/env";
import { safeNextPath } from "@/lib/safe-redirect";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Entrada com e-mail e senha (ADR-014). Mensagem única para e-mail inexistente, senha errada ou
 * cadastro não confirmado. Com fator TOTP verificado, segue para o desafio em /login/2fa.
 */
export async function signInWithPassword(_prev: FormStatus, formData: FormData): Promise<FormStatus> {
  const email = emailInputSchema.safeParse(formData.get("email") ?? "");
  const password = passwordInputSchema.safeParse(formData.get("password") ?? "");
  if (!email.success || !password.success) return { status: "error", message: "Informe e-mail e senha." };

  const ip = await requestIp();
  if (
    !allowAttempt([
      [`login:email:${email.data}`, AUTH_LIMITS.loginByEmail],
      [`login:ip:${ip}`, AUTH_LIMITS.loginByIp],
    ])
  ) {
    return { status: "error", message: TOO_MANY_ATTEMPTS };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword({ email: email.data, password: password.data });
  if (error) {
    if (isRateLimited(error)) return { status: "error", message: TOO_MANY_ATTEMPTS };
    if (error.status !== undefined && error.status >= 500) {
      console.error("[web] falha no login por senha", error.name, error.status);
      return { status: "error", message: GENERIC_AUTH_ERROR };
    }
    return { status: "error", message: LOGIN_FAILED };
  }

  const next = safeNextPath(formData.get("next"));
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2") {
    redirect(next === "/" ? "/login/2fa" : `/login/2fa?next=${encodeURIComponent(next)}`);
  }
  redirect(next);
}

/**
 * Envia o link mágico. A resposta é a mesma para qualquer e-mail válido (evita enumeração).
 * O destino pós-login fica num cookie httpOnly de curta duração, não na URL de callback.
 */
export async function requestMagicLink(_prev: FormStatus, formData: FormData): Promise<FormStatus> {
  const email = emailInputSchema.safeParse(formData.get("email") ?? "");
  if (!email.success) return { status: "error", message: "Informe um e-mail válido." };

  const ip = await requestIp();
  if (
    !allowAttempt([
      [`email:addr:${email.data}`, AUTH_LIMITS.emailByAddress],
      [`email:ip:${ip}`, AUTH_LIMITS.emailByIp],
    ])
  ) {
    return { status: "error", message: TOO_MANY_ATTEMPTS };
  }

  await rememberNextPath(formData.get("next"));
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: email.data,
    options: {
      emailRedirectTo: `${getServerEnv().APP_URL}/auth/callback`,
      shouldCreateUser: true,
    },
  });

  if (error && isRateLimited(error)) return { status: "error", message: TOO_MANY_ATTEMPTS };
  if (error) {
    console.error("[web] falha ao solicitar magic link", error.name, error.status);
    return { status: "error", message: "Não foi possível enviar o link agora. Tente novamente." };
  }
  return {
    status: "success",
    message: "Se o e-mail for válido, você receberá um link de acesso. Abra-o neste mesmo navegador.",
  };
}

/** "Esqueci a senha": mesma resposta exista ou não a conta. O link volta por /auth/confirm. */
export async function requestPasswordReset(_prev: FormStatus, formData: FormData): Promise<FormStatus> {
  const email = emailInputSchema.safeParse(formData.get("email") ?? "");
  if (!email.success) return { status: "error", message: "Informe um e-mail válido." };

  const ip = await requestIp();
  if (
    !allowAttempt([
      [`email:addr:${email.data}`, AUTH_LIMITS.emailByAddress],
      [`email:ip:${ip}`, AUTH_LIMITS.emailByIp],
    ])
  ) {
    return { status: "error", message: TOO_MANY_ATTEMPTS };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email.data, {
    redirectTo: `${getServerEnv().APP_URL}/auth/confirm`,
  });
  if (error && isRateLimited(error)) return { status: "error", message: TOO_MANY_ATTEMPTS };
  if (error && (error.status ?? 0) >= 500) {
    console.error("[web] falha ao pedir recuperação de senha", error.name, error.status);
    return { status: "error", message: GENERIC_AUTH_ERROR };
  }
  return {
    status: "success",
    message:
      "Se houver uma conta com esse e-mail, enviamos um link para criar uma senha nova. Ele vale por pouco tempo e só uma vez.",
  };
}

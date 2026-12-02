"use server";

import { acceptedInvitationSchema } from "@prospect-ai/contracts";
import { redirect } from "next/navigation";
import type { FormStatus } from "@/components/ui";
import { AUTH_LIMITS, TOO_MANY_ATTEMPTS, allowAttempt } from "@/lib/attempt-limiter";
import { isRateLimited, passwordErrorMessage } from "@/lib/auth-errors";
import { rememberNextPath, requestIp } from "@/lib/auth-flow";
import { getServerEnv } from "@/lib/env";
import { invitationPath, isInvitationToken, loadInvitationPreview } from "@/lib/invitations";
import { validateNewPassword } from "@/lib/password-form";
import { requireSession } from "@/lib/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const INVALID = "Convite inválido, expirado ou já usado. Peça um novo a quem convidou você.";

/**
 * Cadastro com senha a partir do convite. O e-mail vem do convite no servidor (nunca do formulário).
 * O Supabase envia o link de confirmação; ao abri-lo, a pessoa volta logada para o convite.
 * Resposta neutra: não revela se o e-mail já tinha conta.
 */
export async function signUpFromInvitation(token: string, _prev: FormStatus, formData: FormData): Promise<FormStatus> {
  if (!isInvitationToken(token)) return { status: "error", message: INVALID };
  const ip = await requestIp();
  if (!allowAttempt([[`signup:ip:${ip}`, AUTH_LIMITS.signupByIp]])) {
    return { status: "error", message: TOO_MANY_ATTEMPTS };
  }

  const preview = await loadInvitationPreview(token);
  if (!preview) return { status: "error", message: INVALID };
  if (!allowAttempt([[`email:addr:${preview.email}`, AUTH_LIMITS.emailByAddress]])) {
    return { status: "error", message: TOO_MANY_ATTEMPTS };
  }
  const checked = validateNewPassword(formData, preview.email);
  if (!checked.ok) return { status: "error", message: checked.message };

  await rememberNextPath(invitationPath(token));
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signUp({
    email: preview.email,
    password: checked.password,
    options: { emailRedirectTo: `${getServerEnv().APP_URL}/auth/confirm` },
  });
  if (error) {
    if (error.code === "weak_password" || isRateLimited(error)) {
      return { status: "error", message: passwordErrorMessage(error) };
    }
    if ((error.status ?? 0) >= 500) {
      console.error("[web] falha no cadastro por convite", error.name, error.status);
      return { status: "error", message: "Não foi possível criar a conta agora. Tente novamente." };
    }
    // Ex.: conta já existente com confirmação desligada. Mesma resposta do caso de sucesso.
  }
  // Confirmação de e-mail desligada no Supabase: a sessão já vem pronta (não recomendado, ver docs).
  if (data.session) redirect(invitationPath(token));
  return {
    status: "success",
    message: `Enviamos um link de confirmação para ${preview.email}. Abra-o neste mesmo navegador para aceitar o convite. Se você já tem conta, entre com sua senha ou peça um link de acesso.`,
  };
}

export async function acceptInvitation(token: string, _prev: FormStatus): Promise<FormStatus> {
  if (!isInvitationToken(token)) return { status: "error", message: INVALID };
  const { api } = await requireSession();
  const result = await api.post("/v1/invitations/accept", acceptedInvitationSchema, { token });
  if (!result.ok) {
    const reason = (result.error.details as { reason?: string } | undefined)?.reason;
    if (reason === "EMAIL_NOT_CONFIRMED") {
      return { status: "error", message: "Confirme seu e-mail pelo link que enviamos antes de aceitar o convite." };
    }
    if (reason === "EMAIL_MISMATCH") {
      return { status: "error", message: "Este convite foi enviado para outro e-mail. Saia e entre com o e-mail do convite." };
    }
    if (result.status === 404) return { status: "error", message: INVALID };
    return { status: "error", message: result.error.message };
  }
  redirect(`/w/${result.data.workspaceId}`);
}

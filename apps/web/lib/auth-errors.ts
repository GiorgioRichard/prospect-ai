/**
 * Erros do Supabase Auth em mensagens pt-BR que não revelam se um e-mail tem conta (ADR-014).
 * Só `code`, `status` e `reasons` são lidos; a mensagem original (em inglês) nunca chega à tela.
 */
export interface AuthErrorLike {
  readonly code?: string | undefined;
  readonly status?: number | undefined;
  readonly name?: string | undefined;
  readonly reasons?: readonly string[] | undefined;
}

export const LOGIN_FAILED =
  "Não foi possível entrar com esses dados. Confira o e-mail e a senha; se acabou de criar a conta, confirme o e-mail primeiro.";
export const GENERIC_AUTH_ERROR = "Não foi possível concluir agora. Tente novamente em instantes.";

export function isRateLimited(error: AuthErrorLike): boolean {
  return error.status === 429 || error.code === "over_request_rate_limit" || error.code === "over_email_send_rate_limit";
}

/** Mensagem para erros de senha nova (cadastro, troca e recuperação). */
export function passwordErrorMessage(error: AuthErrorLike): string {
  if (isRateLimited(error)) return "Muitas tentativas. Aguarde alguns minutos e tente de novo.";
  if (error.code === "weak_password") {
    if (error.reasons?.includes("pwned")) {
      return "Essa senha aparece em vazamentos conhecidos. Escolha outra.";
    }
    return "A senha não atende à política de segurança. Use uma frase longa e pouco previsível.";
  }
  if (error.code === "same_password") return "A nova senha precisa ser diferente da atual.";
  if (error.code === "reauthentication_needed" || error.code === "reauthentication_not_valid") {
    return "Por segurança, saia e entre de novo antes de trocar a senha.";
  }
  if (error.code === "insufficient_aal") {
    return "Confirme o código do app autenticador antes de trocar a senha.";
  }
  return GENERIC_AUTH_ERROR;
}

export function mfaErrorMessage(error: AuthErrorLike): string {
  if (isRateLimited(error)) return "Muitas tentativas. Aguarde alguns minutos e tente de novo.";
  if (
    error.code === "mfa_verification_failed" ||
    error.code === "mfa_challenge_expired" ||
    error.code === "mfa_verification_rejected" ||
    error.status === 422 ||
    error.status === 400
  ) {
    return "Código inválido ou expirado. Confira o horário do celular e digite o código atual.";
  }
  return GENERIC_AUTH_ERROR;
}

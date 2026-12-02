/**
 * Regras de conta (E19, ADR-014): política de senha e exigência de 2FA por papel.
 * A senha nunca é guardada por nós: o Supabase Auth a recebe já validada por estas regras.
 */
import type { WorkspaceRole } from "./rbac.js";

export const PASSWORD_MIN_LENGTH = 12;
/** bcrypt (usado pelo Supabase Auth) ignora o que passa de 72 bytes. */
export const PASSWORD_MAX_BYTES = 72;

export type PasswordProblem = "TOO_SHORT" | "TOO_LONG" | "COMMON" | "CONTAINS_EMAIL" | "REPETITIVE";

export const PASSWORD_PROBLEM_MESSAGES: Readonly<Record<PasswordProblem, string>> = {
  TOO_SHORT: `Use pelo menos ${PASSWORD_MIN_LENGTH} caracteres.`,
  TOO_LONG: `Use no máximo ${PASSWORD_MAX_BYTES} bytes (cerca de ${PASSWORD_MAX_BYTES} letras sem acento).`,
  COMMON: "Essa senha é muito comum. Escolha outra.",
  CONTAINS_EMAIL: "A senha não pode conter o seu e-mail.",
  REPETITIVE: "A senha não pode ser só um caractere ou uma sequência repetida.",
};

/**
 * Senhas muito usadas (amostra das listas públicas de senhas vazadas, já com 12+ caracteres).
 * A verificação completa contra vazamentos é a do Supabase (HaveIBeenPwned), ligada no painel.
 */
const COMMON_PASSWORDS: ReadonlySet<string> = new Set([
  "123456789012",
  "1234567890123",
  "12345678910111213",
  "123123123123",
  "111111111111",
  "000000000000",
  "abcdefghijkl",
  "qwertyuiopas",
  "qwertyuiop123",
  "qwertyqwerty",
  "asdfghjklçç",
  "passwordpassword",
  "password1234",
  "password123456",
  "senhasenha12",
  "senha1234567",
  "senha12345678",
  "minhasenha123",
  "iloveyou1234",
  "trocarasenha",
  "mudar123456",
  "prospectai123",
  "prospect123456",
  "administrator",
  "administrador",
  "admin1234567",
  "welcome12345",
  "bemvindo1234",
  "letmein12345",
  "brasil123456",
  "flamengo1234",
  "corinthians1",
  "palmeiras123",
]);

function isRepetitive(password: string): boolean {
  // "aaaaaaaaaaaa", "abcabcabcabc", "121212121212": a senha é uma repetição de um trecho curto.
  for (let size = 1; size <= 4; size += 1) {
    const chunk = password.slice(0, size);
    if (chunk.repeat(Math.ceil(password.length / size)).slice(0, password.length) === password) return true;
  }
  return false;
}

/** Problemas da senha (lista vazia = aceita). Sem regras de composição (NIST SP 800-63B). */
export function checkPassword(password: string, email?: string | null): PasswordProblem[] {
  const problems: PasswordProblem[] = [];
  const length = [...password].length;
  if (length < PASSWORD_MIN_LENGTH) problems.push("TOO_SHORT");
  if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) problems.push("TOO_LONG");

  const lowered = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lowered)) problems.push("COMMON");
  if (length > 0 && isRepetitive(lowered)) problems.push("REPETITIVE");

  const localPart = email?.split("@")[0]?.toLowerCase() ?? "";
  if (localPart.length >= 3 && lowered.includes(localPart)) problems.push("CONTAINS_EMAIL");
  return problems;
}

/** Papéis que precisam de sessão AAL2 (TOTP verificado) para usar o workspace. */
export function requiresMfa(role: WorkspaceRole): boolean {
  return role === "OWNER" || role === "ADMIN";
}

export type AssuranceLevel = "aal1" | "aal2";

/** Convite vale 7 dias (o banco aceita até 30). */
export const INVITATION_TTL_DAYS = 7;

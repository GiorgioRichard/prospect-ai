import { PASSWORD_PROBLEM_MESSAGES, checkPassword } from "@prospect-ai/domain";
import { passwordInputSchema } from "./auth-flow";

/** Valida senha nova + confirmação pela política do domínio; devolve a mensagem do primeiro problema. */
export function validateNewPassword(
  formData: FormData,
  email: string | null,
): { ok: true; password: string } | { ok: false; message: string } {
  const password = passwordInputSchema.safeParse(formData.get("password") ?? "");
  const confirmation = String(formData.get("passwordConfirmation") ?? "");
  if (!password.success) return { ok: false, message: "Informe a senha nova." };
  const problem = checkPassword(password.data, email)[0];
  if (problem) return { ok: false, message: PASSWORD_PROBLEM_MESSAGES[problem] };
  if (password.data !== confirmation) return { ok: false, message: "A confirmação não é igual à senha." };
  return { ok: true, password: password.data };
}

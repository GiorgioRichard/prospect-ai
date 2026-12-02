"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormStatus } from "@/components/ui";
import { AUTH_LIMITS, TOO_MANY_ATTEMPTS, allowAttempt } from "@/lib/attempt-limiter";
import { passwordErrorMessage } from "@/lib/auth-errors";
import { totpCodeSchema } from "@/lib/auth-flow";
import { validateNewPassword } from "@/lib/password-form";
import { verifyAnyTotp } from "@/lib/mfa";
import { safeNextPath } from "@/lib/safe-redirect";
import { requireSession } from "@/lib/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Cria ou troca a senha da conta logada (também usado depois do link de recuperação). */
export async function changePassword(_prev: FormStatus, formData: FormData): Promise<FormStatus> {
  const { userId, email } = await requireSession();
  if (!allowAttempt([[`password:user:${userId}`, AUTH_LIMITS.passwordChangeByUser]])) {
    return { status: "error", message: TOO_MANY_ATTEMPTS };
  }
  const checked = validateNewPassword(formData, email);
  if (!checked.ok) return { status: "error", message: checked.message };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.updateUser({ password: checked.password });
  if (error) return { status: "error", message: passwordErrorMessage(error) };
  return { status: "success", message: "Senha salva. Use-a na próxima vez que entrar." };
}

export type EnrollState =
  | { readonly status: "idle" }
  | { readonly status: "error"; readonly message: string }
  | { readonly status: "enrolling"; readonly factorId: string; readonly qrDataUri: string; readonly secret: string };

/** SVG do QR em base64 (o `data:` sem codificação quebra com `#` e aspas). */
function toBase64SvgDataUri(qrCode: string): string | null {
  const comma = qrCode.indexOf(",");
  const svg = comma >= 0 ? qrCode.slice(comma + 1) : qrCode;
  if (!svg.trimStart().startsWith("<svg") && !svg.trimStart().startsWith("<?xml")) return null;
  return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
}

/** Começa a matrícula de um app autenticador: QR e segredo ficam na tela até o código ser confirmado. */
export async function startTotpEnrollment(_prev: EnrollState): Promise<EnrollState> {
  await requireSession();
  const supabase = await createSupabaseServerClient();

  // Matrículas abandonadas (não verificadas) ocupam vaga e nome: removidas antes de começar outra.
  const { data: factors } = await supabase.auth.mfa.listFactors();
  for (const factor of factors?.all ?? []) {
    if (factor.factor_type === "totp" && factor.status === "unverified") {
      await supabase.auth.mfa.unenroll({ factorId: factor.id });
    }
  }
  const verifiedCount = factors?.totp.filter((f) => f.status === "verified").length ?? 0;

  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    issuer: "Prospect AI",
    friendlyName: `App autenticador ${verifiedCount + 1}`,
  });
  if (error || data.type !== "totp") {
    console.error("[web] falha ao iniciar matrícula TOTP", error?.name, error?.status);
    return { status: "error", message: "Não foi possível iniciar a configuração agora. Tente novamente." };
  }
  const qrDataUri = toBase64SvgDataUri(data.totp.qr_code);
  if (!qrDataUri) return { status: "error", message: "Não foi possível gerar o QR code. Use o código em texto." };
  return { status: "enrolling", factorId: data.id, qrDataUri, secret: data.totp.secret };
}

const factorIdSchema = z.string().min(1).max(64).regex(/^[A-Za-z0-9-]+$/);

/** Confirma a matrícula com o primeiro código: o fator vira verificado e a sessão sobe para AAL2. */
export async function confirmTotpEnrollment(_prev: FormStatus, formData: FormData): Promise<FormStatus> {
  const { userId } = await requireSession();
  const factorId = factorIdSchema.safeParse(formData.get("factorId"));
  const code = totpCodeSchema.safeParse(formData.get("code") ?? "");
  if (!factorId.success) return { status: "error", message: "Recomece a configuração." };
  if (!code.success) return { status: "error", message: "Digite os 6 números do app autenticador." };
  if (!allowAttempt([[`mfa:user:${userId}`, AUTH_LIMITS.mfaByUser]])) {
    return { status: "error", message: TOO_MANY_ATTEMPTS };
  }

  const supabase = await createSupabaseServerClient();
  const result = await verifyAnyTotp(supabase, [factorId.data], code.data);
  if (!result.ok) return { status: "error", message: result.message };
  const next = safeNextPath(formData.get("next"), "");
  redirect(next ? next : "/conta/2fa?ativado=1");
}

/** Remove um app autenticador (o Supabase exige sessão AAL2 para isso). */
export async function removeTotpFactor(factorId: string, _prev: FormStatus): Promise<FormStatus> {
  await requireSession();
  const parsed = factorIdSchema.safeParse(factorId);
  if (!parsed.success) return { status: "error", message: "App autenticador inválido." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.mfa.unenroll({ factorId: parsed.data });
  if (error) {
    return {
      status: "error",
      message:
        error.code === "insufficient_aal"
          ? "Confirme um código do app autenticador antes de remover."
          : "Não foi possível remover agora. Tente novamente.",
    };
  }
  redirect("/conta/2fa?removido=1");
}

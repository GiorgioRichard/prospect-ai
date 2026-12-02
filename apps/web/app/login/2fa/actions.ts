"use server";

import { redirect } from "next/navigation";
import type { FormStatus } from "@/components/ui";
import { AUTH_LIMITS, TOO_MANY_ATTEMPTS, allowAttempt } from "@/lib/attempt-limiter";
import { totpCodeSchema } from "@/lib/auth-flow";
import { listVerifiedTotp, verifyAnyTotp } from "@/lib/mfa";
import { safeNextPath } from "@/lib/safe-redirect";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Desafio do login (AAL1 → AAL2) com o código de 6 dígitos do app autenticador. */
export async function verifyLoginCode(_prev: FormStatus, formData: FormData): Promise<FormStatus> {
  const code = totpCodeSchema.safeParse(formData.get("code") ?? "");
  if (!code.success) return { status: "error", message: "Digite os 6 números do app autenticador." };

  const supabase = await createSupabaseServerClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (typeof userId !== "string") redirect("/login");
  if (!allowAttempt([[`mfa:user:${userId}`, AUTH_LIMITS.mfaByUser]])) {
    return { status: "error", message: TOO_MANY_ATTEMPTS };
  }

  const factors = await listVerifiedTotp(supabase);
  if (!factors || factors.length === 0) redirect("/");
  const result = await verifyAnyTotp(
    supabase,
    factors.map((f) => f.id),
    code.data,
  );
  if (!result.ok) return { status: "error", message: result.message };
  redirect(safeNextPath(formData.get("next")));
}

import { z } from "zod";

/** Tipos de OTP aceitos no link do e-mail (link mágico, confirmação de cadastro, recuperação, troca de e-mail). */
const confirmParamsSchema = z.object({
  token_hash: z.string().min(16).max(512).regex(/^[A-Za-z0-9_-]+$/),
  type: z.enum(["email", "magiclink", "signup", "recovery", "email_change"]),
});

export type ConfirmParams = {
  tokenHash: string;
  type: "email" | "magiclink" | "signup" | "recovery" | "email_change";
};

export function parseConfirmParams(searchParams: URLSearchParams): ConfirmParams | null {
  const parsed = confirmParamsSchema.safeParse({
    token_hash: searchParams.get("token_hash") ?? undefined,
    type: searchParams.get("type") ?? undefined,
  });
  return parsed.success ? { tokenHash: parsed.data.token_hash, type: parsed.data.type } : null;
}

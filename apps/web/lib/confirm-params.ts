import { z } from "zod";

/** Tipos de OTP aceitos no link do e-mail. Outros fluxos (recuperação, convite) entram quando existirem. */
const confirmParamsSchema = z.object({
  token_hash: z.string().min(16).max(512).regex(/^[A-Za-z0-9_-]+$/),
  type: z.enum(["email", "magiclink"]),
});

export type ConfirmParams = { tokenHash: string; type: "email" | "magiclink" };

export function parseConfirmParams(searchParams: URLSearchParams): ConfirmParams | null {
  const parsed = confirmParamsSchema.safeParse({
    token_hash: searchParams.get("token_hash") ?? undefined,
    type: searchParams.get("type") ?? undefined,
  });
  return parsed.success ? { tokenHash: parsed.data.token_hash, type: parsed.data.type } : null;
}

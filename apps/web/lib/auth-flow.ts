import { cookies, headers } from "next/headers";
import { z } from "zod";
import { NEXT_PATH_COOKIE, NEXT_PATH_COOKIE_PATH } from "./auth-cookies";
import { clientIp } from "./attempt-limiter";
import { safeNextPath } from "./safe-redirect";

export const emailInputSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));
/** Teto só para não aceitar corpos enormes; a política real está em @prospect-ai/domain. */
export const passwordInputSchema = z.string().min(1).max(256);
export const totpCodeSchema = z.string().trim().regex(/^\d{6}$/);

/**
 * Guarda o destino pós-confirmação num cookie httpOnly curto, lido só pelas rotas /auth/*
 * (link mágico, confirmação de cadastro). Nunca vai na URL do e-mail.
 */
export async function rememberNextPath(next: unknown): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(NEXT_PATH_COOKIE, safeNextPath(next), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: NEXT_PATH_COOKIE_PATH,
    maxAge: 60 * 60,
  });
}

export async function requestIp(): Promise<string> {
  return clientIp(await headers());
}

import type { CookieOptionsWithName } from "@supabase/ssr";

/**
 * A sessão só é lida no servidor (não há cliente Supabase no navegador),
 * então os cookies podem ser httpOnly: JavaScript da página não acessa o token.
 */
export const SESSION_COOKIE_OPTIONS: CookieOptionsWithName = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
};

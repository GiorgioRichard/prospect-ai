import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getServerEnv } from "../env";
import { SESSION_COOKIE_OPTIONS } from "./cookie-options";

/** Cliente Supabase para Server Components, Server Actions e Route Handlers. */
export async function createSupabaseServerClient() {
  // cookies() primeiro: marca a rota como dinâmica antes de ler o ambiente (o build não tem .env).
  const cookieStore = await cookies();
  const env = getServerEnv();

  return createServerClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
    cookieOptions: SESSION_COOKIE_OPTIONS,
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (cookiesToSet) => {
        try {
          for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options);
        } catch {
          // Server Components não podem gravar cookies; o proxy renova a sessão a cada request.
        }
      },
    },
  });
}

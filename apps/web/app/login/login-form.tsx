"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Button, FormMessage, IDLE, inputStyles } from "@/components/ui";
import { requestMagicLink, signInWithPassword } from "./actions";

export function PasswordLoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(signInWithPassword, IDLE);

  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="next" value={next} />
      <div className="flex flex-col gap-2">
        <label htmlFor="login-email" className="text-sm font-medium">
          E-mail
        </label>
        <input id="login-email" name="email" type="email" autoComplete="email" required className={inputStyles} />
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <label htmlFor="login-password" className="text-sm font-medium">
            Senha
          </label>
          <Link href="/login/recuperar" className="text-sm text-primary underline-offset-4 hover:underline">
            Esqueci a senha
          </Link>
        </div>
        <input
          id="login-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className={inputStyles}
        />
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Entrando…" : "Entrar"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function MagicLinkForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(requestMagicLink, IDLE);

  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="next" value={next} />
      <div className="flex flex-col gap-2">
        <label htmlFor="magic-email" className="text-sm font-medium">
          E-mail
        </label>
        <input
          id="magic-email"
          name="email"
          type="email"
          autoComplete="email"
          required
          className={inputStyles}
          aria-describedby="magic-help"
        />
        <p id="magic-help" className="text-sm text-muted">
          Enviamos um link de uso único. Abra-o neste mesmo navegador.
        </p>
      </div>
      <Button type="submit" variant="secondary" disabled={pending}>
        {pending ? "Enviando…" : "Enviar link de acesso"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

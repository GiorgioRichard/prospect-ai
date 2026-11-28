"use client";

import { useActionState } from "react";
import { Button, FormMessage, IDLE, inputStyles } from "@/components/ui";
import { requestMagicLink } from "./actions";

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(requestMagicLink, IDLE);

  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="next" value={next} />
      <div className="flex flex-col gap-2">
        <label htmlFor="email" className="text-sm font-medium">
          E-mail
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          className={inputStyles}
          aria-describedby="email-help"
        />
        <p id="email-help" className="text-sm text-muted">
          Enviaremos um link de acesso. Não usamos senha.
        </p>
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Enviando…" : "Enviar link de acesso"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

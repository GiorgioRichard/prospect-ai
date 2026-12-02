"use client";

import { useActionState } from "react";
import { Button, FormMessage, IDLE, inputStyles } from "@/components/ui";
import { requestPasswordReset } from "../actions";

export function ResetRequestForm() {
  const [state, action, pending] = useActionState(requestPasswordReset, IDLE);

  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <div className="flex flex-col gap-2">
        <label htmlFor="reset-email" className="text-sm font-medium">
          E-mail
        </label>
        <input id="reset-email" name="email" type="email" autoComplete="email" required className={inputStyles} />
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Enviando…" : "Enviar link de recuperação"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

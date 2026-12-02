"use client";

import { useActionState } from "react";
import { NewPasswordFields } from "@/components/password-fields";
import { Button, FormMessage, IDLE } from "@/components/ui";
import { acceptInvitation, signUpFromInvitation } from "./actions";

export function InvitationSignUpForm({ token, minLength }: { readonly token: string; readonly minLength: number }) {
  const [state, action, pending] = useActionState(signUpFromInvitation.bind(null, token), IDLE);
  if (state.status === "success") {
    return (
      <p role="status" className="text-sm">
        {state.message}
      </p>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <NewPasswordFields idPrefix="invite" minLength={minLength} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Criando…" : "Criar conta"}
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function AcceptInvitationForm({ token }: { readonly token: string }) {
  const [state, action, pending] = useActionState(acceptInvitation.bind(null, token), IDLE);
  return (
    <form action={action} className="flex flex-col gap-3">
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Aceitando…" : "Aceitar convite"}
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

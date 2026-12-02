"use client";

import { useActionState } from "react";
import { Button, FormMessage, IDLE, inputStyles, type FormStatus } from "@/components/ui";

/** Campo do código de 6 dígitos (teclado numérico e preenchimento do SO no celular). */
export function TotpCodeForm({
  action: serverAction,
  hidden = {},
  submitLabel,
  pendingLabel = "Confirmando…",
  idPrefix,
}: {
  readonly action: (prev: FormStatus, formData: FormData) => Promise<FormStatus>;
  readonly hidden?: Readonly<Record<string, string>>;
  readonly submitLabel: string;
  readonly pendingLabel?: string;
  readonly idPrefix: string;
}) {
  const [state, action, pending] = useActionState(serverAction, IDLE);
  const inputId = `${idPrefix}-code`;

  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <div className="flex flex-col gap-2">
        <label htmlFor={inputId} className="text-sm font-medium">
          Código de 6 dígitos
        </label>
        <input
          id={inputId}
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          required
          className={`${inputStyles} font-mono tracking-[0.3em]`}
          aria-describedby={`${idPrefix}-help`}
        />
        <p id={`${idPrefix}-help`} className="text-sm text-muted">
          Abra o app autenticador (Google Authenticator, Microsoft Authenticator, 1Password e similares) e digite
          o código atual do Prospect AI.
        </p>
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? pendingLabel : submitLabel}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

"use client";

import { useActionState } from "react";
import { NewPasswordFields } from "@/components/password-fields";
import { TotpCodeForm } from "@/components/totp-code-form";
import { Button, FormMessage, IDLE } from "@/components/ui";
import {
  changePassword,
  confirmTotpEnrollment,
  removeTotpFactor,
  startTotpEnrollment,
  type EnrollState,
} from "./actions";

export function ChangePasswordForm({ minLength }: { readonly minLength: number }) {
  const [state, action, pending] = useActionState(changePassword, IDLE);
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <NewPasswordFields idPrefix="account" minLength={minLength} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : "Salvar senha"}
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

const ENROLL_IDLE: EnrollState = { status: "idle" };

/** Matrícula: botão → QR + segredo em texto → código de confirmação. */
export function TotpEnrollment({ next, hasFactors }: { readonly next: string; readonly hasFactors: boolean }) {
  const [state, action, pending] = useActionState(startTotpEnrollment, ENROLL_IDLE);

  if (state.status === "enrolling") {
    return (
      <div className="flex flex-col gap-5">
        <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm">
          <li>Abra o app autenticador no celular e escolha adicionar uma conta.</li>
          <li>Leia o QR code abaixo ou digite a chave em texto.</li>
          <li>Digite o código de 6 dígitos que o app mostrar.</li>
        </ol>
        <div className="flex flex-col items-start gap-4 sm:flex-row">
          {/* QR gerado pelo Supabase, servido como imagem data: (permitida pela CSP em img-src). */}
          <img
            src={state.qrDataUri}
            alt="QR code para cadastrar o Prospect AI no app autenticador"
            width={176}
            height={176}
            className="rounded-lg border border-border bg-white p-2"
          />
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-sm font-medium">Chave para digitar</p>
            <code data-testid="totp-secret" className="text-sm break-all">
              {state.secret}
            </code>
            <p className="text-sm text-muted">Tipo: baseada em tempo, 6 dígitos, 30 segundos.</p>
          </div>
        </div>
        <TotpCodeForm
          action={confirmTotpEnrollment}
          hidden={{ factorId: state.factorId, next }}
          submitLabel="Ativar verificação em duas etapas"
          pendingLabel="Ativando…"
          idPrefix="enroll"
        />
      </div>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-3">
      <div>
        <Button type="submit" variant={hasFactors ? "secondary" : "primary"} disabled={pending}>
          {pending ? "Preparando…" : hasFactors ? "Cadastrar outro app autenticador" : "Configurar app autenticador"}
        </Button>
      </div>
      {state.status === "error" ? (
        <p role="alert" className="text-sm text-danger">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}

export function RemoveFactorForm({ factorId, label }: { readonly factorId: string; readonly label: string }) {
  const [state, action, pending] = useActionState(removeTotpFactor.bind(null, factorId), IDLE);
  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (!window.confirm(`Remover ${label}? Você não poderá mais usar este app para entrar.`)) event.preventDefault();
      }}
      className="flex flex-wrap items-center gap-2"
    >
      <Button type="submit" variant="danger" disabled={pending} aria-label={`Remover ${label}`}>
        Remover
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

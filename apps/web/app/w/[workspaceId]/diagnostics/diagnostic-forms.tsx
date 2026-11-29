"use client";

import { SHARE_DEFAULT_DAYS } from "@prospect-ai/domain";
import { useActionState, useId } from "react";
import { Button, FormMessage, IDLE, inputStyles } from "@/components/ui";
import { CopyButton } from "../messages/message-forms";
import { createShare, generateDiagnostic, revokeShare, type ShareState } from "./actions";

export function GenerateDiagnosticForm({
  workspaceId,
  leadId,
  idempotencyKey,
  evidences,
}: {
  workspaceId: string;
  leadId: string;
  idempotencyKey: string;
  evidences: { id: string; label: string; detail: string; issue: boolean }[];
}) {
  const [state, action, pending] = useActionState(generateDiagnostic.bind(null, workspaceId, leadId, idempotencyKey), IDLE);
  return (
    <form action={action} className="flex flex-col gap-3">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Evidências aprovadas e vigentes que entram no PDF</legend>
        {evidences.map((e) => (
          <label key={e.id} className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="evidenceId" value={e.id} defaultChecked className="mt-1" />
            <span>
              {e.label} <span className={e.issue ? "text-danger" : "text-muted"}>— {e.detail}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Gerando…" : "Gerar nova versão do diagnóstico"}
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

const SHARE_IDLE: ShareState = { status: "idle" };

export function ShareForm({
  workspaceId,
  diagnosticId,
  versionId,
  leadId,
}: {
  workspaceId: string;
  diagnosticId: string;
  versionId: string;
  leadId: string;
}) {
  const [state, action, pending] = useActionState(createShare.bind(null, workspaceId, diagnosticId, versionId, leadId), SHARE_IDLE);
  const id = useId();
  return (
    <form action={action} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={id} className="text-xs text-muted">
            Validade do link
          </label>
          <select id={id} name="days" defaultValue={String(SHARE_DEFAULT_DAYS)} className={`${inputStyles} w-32`}>
            <option value="7">7 dias</option>
            <option value="30">30 dias</option>
            <option value="90">90 dias</option>
          </select>
        </div>
        <Button type="submit" variant="secondary" disabled={pending}>
          Criar link para enviar
        </Button>
      </div>
      <FormMessage state={state} />
      {state.status === "success" && state.url ? (
        <div className="flex flex-wrap items-center gap-2">
          <input readOnly value={state.url} aria-label="Link do relatório" className={`${inputStyles} flex-1 font-mono text-xs`} />
          <CopyButton text={state.url} />
        </div>
      ) : null}
    </form>
  );
}

export function RevokeShareButton({ workspaceId, shareId, leadId }: { workspaceId: string; shareId: string; leadId: string }) {
  const bound = revokeShare.bind(null, workspaceId, shareId, leadId);
  const [state, action, pending] = useActionState((prev: typeof IDLE) => bound(prev), IDLE);
  return (
    <form action={action} className="inline-flex flex-col gap-1">
      <Button type="submit" variant="danger" disabled={pending}>
        Revogar
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

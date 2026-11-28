"use client";

import { useActionState, useId } from "react";
import { Button, FormMessage, IDLE, inputStyles } from "@/components/ui";
import { reviewEvidence } from "./review-actions";

/** Aprovar ou rejeitar uma evidência (rejeição exige motivo). */
export function ReviewForm({
  workspaceId,
  evidenceId,
  status,
  signalLabel,
}: {
  workspaceId: string;
  evidenceId: string;
  status: string;
  signalLabel: string;
}) {
  const [state, action, pending] = useActionState(reviewEvidence.bind(null, workspaceId, evidenceId, status), IDLE);
  const noteId = useId();
  if (state.status === "success") return <FormMessage state={state} />;
  return (
    <form action={action} className="flex min-w-56 flex-col gap-2" aria-label={`Revisar: ${signalLabel}`}>
      <label htmlFor={noteId} className="text-xs text-muted">
        Nota (obrigatória para rejeitar)
      </label>
      <textarea id={noteId} name="note" rows={2} maxLength={1000} className={`${inputStyles} py-2`} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" name="decision" value="APPROVE" disabled={pending}>
          Aprovar
        </Button>
        <Button type="submit" name="decision" value="REJECT" variant="danger" disabled={pending}>
          Rejeitar
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

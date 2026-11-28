"use client";

import { useActionState, useId } from "react";
import { Button, FormMessage, IDLE, inputStyles } from "@/components/ui";
import { generateRadar, sendRadarFeedback } from "./actions";

export function GenerateRadarButton({ workspaceId, profileId, idempotencyKey }: { workspaceId: string; profileId: string; idempotencyKey: string }) {
  const [state, action, pending] = useActionState(generateRadar.bind(null, workspaceId, profileId, idempotencyKey), IDLE);
  return (
    <form action={action} className="flex flex-col gap-1">
      <Button type="submit" disabled={pending}>
        {pending ? "Gerando…" : "Gerar radar desta semana"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function FeedbackForm({
  workspaceId,
  itemId,
  mine,
  leadName,
}: {
  workspaceId: string;
  itemId: string;
  mine: boolean | null;
  leadName: string;
}) {
  const [state, action, pending] = useActionState(sendRadarFeedback.bind(null, workspaceId, itemId), IDLE);
  const noteId = useId();
  return (
    <form action={action} className="flex min-w-48 flex-col gap-2" aria-label={`Feedback sobre ${leadName}`}>
      <label htmlFor={noteId} className="sr-only">
        Nota (opcional)
      </label>
      <input id={noteId} name="note" maxLength={500} placeholder="Nota (opcional)" className={inputStyles} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" name="relevant" value="true" variant={mine === true ? "primary" : "secondary"} disabled={pending} aria-pressed={mine === true}>
          Relevante
        </Button>
        <Button type="submit" name="relevant" value="false" variant={mine === false ? "primary" : "secondary"} disabled={pending} aria-pressed={mine === false}>
          Não relevante
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

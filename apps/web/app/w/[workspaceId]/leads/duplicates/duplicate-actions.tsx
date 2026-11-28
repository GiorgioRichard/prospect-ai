"use client";

import { useActionState } from "react";
import { Button, FormMessage, IDLE } from "@/components/ui";
import { dismissDuplicate, mergeDuplicate } from "./actions";

export function DuplicateActions({ workspaceId, candidateId, label }: { workspaceId: string; candidateId: string; label: string }) {
  const [mergeState, merge, merging] = useActionState(mergeDuplicate.bind(null, workspaceId, candidateId), IDLE);
  const [dismissState, dismiss, dismissing] = useActionState(dismissDuplicate.bind(null, workspaceId, candidateId), IDLE);
  const busy = merging || dismissing;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <form
          action={merge}
          onSubmit={(event) => {
            if (!window.confirm(`Juntar “${label}”? O registro mais recente será removido e os dados vão para o mais antigo.`)) {
              event.preventDefault();
            }
          }}
        >
          <Button type="submit" disabled={busy}>
            Juntar
          </Button>
        </form>
        <form action={dismiss}>
          <Button type="submit" variant="secondary" disabled={busy}>
            Não são a mesma empresa
          </Button>
        </form>
      </div>
      <FormMessage state={mergeState.status !== "idle" ? mergeState : dismissState} />
    </div>
  );
}

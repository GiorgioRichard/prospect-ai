"use client";

import { LOST_REASONS, LOST_REASON_LABELS, PIPELINE_STAGES, STAGE_LABELS, type PipelineStage } from "@prospect-ai/domain";
import { useActionState, useId, useState } from "react";
import { Button, FormMessage, IDLE, inputStyles } from "@/components/ui";
import { addLeadNote, moveLead } from "./actions";

/** "Mover para…" acessível por teclado (alternativa ao arrastar). Perdido pede o motivo. */
export function MoveStageForm({
  workspaceId,
  leadId,
  stage,
  version,
  leadName,
  compact = false,
}: {
  workspaceId: string;
  leadId: string;
  stage: PipelineStage;
  version: number;
  leadName: string;
  compact?: boolean;
}) {
  const [state, action, pending] = useActionState(moveLead.bind(null, workspaceId, leadId, version), IDLE);
  const [target, setTarget] = useState<PipelineStage | "">("");
  const stageId = useId();
  const reasonId = useId();
  const noteId = useId();
  return (
    <form action={action} className="flex flex-col gap-2" aria-label={`Mover ${leadName}`}>
      <label htmlFor={stageId} className={compact ? "sr-only" : "text-sm font-medium"}>
        Mover para
      </label>
      <select
        id={stageId}
        name="stage"
        value={target}
        onChange={(e) => setTarget(e.target.value as PipelineStage | "")}
        className={inputStyles}
        required
      >
        <option value="">{compact ? "Mover para…" : "Escolha a etapa"}</option>
        {PIPELINE_STAGES.filter((s) => s !== stage).map((s) => (
          <option key={s} value={s}>
            {STAGE_LABELS[s]}
          </option>
        ))}
      </select>
      {target === "LOST" ? (
        <>
          <label htmlFor={reasonId} className="text-xs text-muted">
            Motivo da perda
          </label>
          <select id={reasonId} name="lostReason" className={inputStyles} required defaultValue="">
            <option value="" disabled>
              Escolha o motivo
            </option>
            {LOST_REASONS.map((r) => (
              <option key={r} value={r}>
                {LOST_REASON_LABELS[r]}
              </option>
            ))}
          </select>
        </>
      ) : null}
      {target ? (
        <>
          <label htmlFor={noteId} className="text-xs text-muted">
            Nota {target === "LOST" ? "(obrigatória se o motivo for “Outro”)" : "(opcional)"}
          </label>
          <input id={noteId} name="note" maxLength={1000} className={inputStyles} />
          <Button type="submit" disabled={pending}>
            {pending ? "Movendo…" : "Mover"}
          </Button>
        </>
      ) : null}
      <FormMessage state={state} />
    </form>
  );
}

export function NoteForm({ workspaceId, leadId }: { workspaceId: string; leadId: string }) {
  const [state, action, pending] = useActionState(addLeadNote.bind(null, workspaceId, leadId), IDLE);
  const id = useId();
  return (
    <form action={action} className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium">
        Nova anotação
      </label>
      <textarea id={id} name="text" rows={2} maxLength={1000} required className={`${inputStyles} py-2`} />
      <div>
        <Button type="submit" variant="secondary" disabled={pending}>
          Registrar anotação
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

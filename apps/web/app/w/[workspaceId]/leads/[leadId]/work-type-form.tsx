"use client";

import type { ServiceCode } from "@prospect-ai/domain";
import { useActionState } from "react";
import { Icon } from "@/components/icons/icon";
import { Button, FormMessage, IDLE } from "@/components/ui";
import { WorkTypeChip } from "@/components/work-type";
import { WORK_TYPE_OPTION_GROUPS } from "@/lib/work-types";
import { saveWorkTypes } from "./work-type-actions";

/** Aceitar a sugestão do sistema com um clique (grava como SUGGESTED). */
export function AcceptSuggestionForm({
  workspaceId,
  leadId,
  current,
  suggestion,
}: {
  readonly workspaceId: string;
  readonly leadId: string;
  readonly current: readonly ServiceCode[];
  readonly suggestion: readonly ServiceCode[];
}) {
  const [state, action, pending] = useActionState(saveWorkTypes.bind(null, workspaceId, leadId, [...current]), IDLE);
  const merged = [...new Set([...current, ...suggestion])];
  return (
    <form action={action} className="flex flex-col gap-2">
      {merged.map((code) => (
        <input key={code} type="hidden" name="workType" value={code} />
      ))}
      <input type="hidden" name="acceptSuggestion" value="true" />
      <div>
        <Button type="submit" disabled={pending}>
          <Icon name="check" size={16} /> {pending ? "Salvando…" : "Aceitar sugestão"}
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

/** Marcar, trocar ou remover à mão (grava como MANUAL os tipos novos). */
export function WorkTypeForm({
  workspaceId,
  leadId,
  current,
}: {
  readonly workspaceId: string;
  readonly leadId: string;
  readonly current: readonly ServiceCode[];
}) {
  const [state, action, pending] = useActionState(saveWorkTypes.bind(null, workspaceId, leadId, [...current]), IDLE);
  return (
    <form action={action} className="flex flex-col gap-4" aria-label="Escolher tipo de trabalho">
      <input type="hidden" name="acceptSuggestion" value="false" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {WORK_TYPE_OPTION_GROUPS.map((group) => (
          <fieldset key={group.group} className="flex flex-col gap-1.5">
            <legend className="mb-1 flex items-center gap-1.5 text-sm font-medium">
              <Icon name={group.icon} size={16} /> {group.label}
            </legend>
            {group.options.map((option) => (
              <label key={option.value} className="flex min-h-11 items-center gap-2 text-sm sm:min-h-8">
                <input
                  type="checkbox"
                  name="workType"
                  value={option.value}
                  defaultChecked={current.includes(option.value)}
                  className="size-4"
                />
                {option.label}
              </label>
            ))}
          </fieldset>
        ))}
      </div>
      <div>
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Salvando…" : "Salvar tipos de trabalho"}
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function SuggestionPreview({ suggestion }: { readonly suggestion: readonly ServiceCode[] }) {
  return (
    <ul aria-label="Tipos de trabalho sugeridos" className="flex flex-wrap gap-1">
      {suggestion.map((code) => (
        <li key={code}>
          <WorkTypeChip code={code} suggested />
        </li>
      ))}
    </ul>
  );
}

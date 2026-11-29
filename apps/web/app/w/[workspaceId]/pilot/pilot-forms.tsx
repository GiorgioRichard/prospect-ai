"use client";

import { NICHES, NICHE_CODES, PILOT_DECISIONS, PILOT_DECISION_LABELS, PILOT_DEFAULTS } from "@prospect-ai/domain";
import { useActionState, useId } from "react";
import { CityPicker } from "@/components/city-picker";
import { Button, FormMessage, IDLE, inputStyles, type FormStatus } from "@/components/ui";
import { searchMunicipalities } from "../settings/profiles/actions";
import { addCost, checkGate, createPilot, decidePilot, removeCost } from "./actions";

export function CreatePilotForm({ workspaceId, today }: { workspaceId: string; today: string }) {
  const [state, action, pending] = useActionState(createPilot.bind(null, workspaceId), IDLE);
  const base = useId();
  return (
    <form action={action} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <label htmlFor={`${base}-name`} className="text-sm font-medium">
          Nome do piloto
        </label>
        <input id={`${base}-name`} name="name" required maxLength={100} className={inputStyles} />
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">Segmentos (o PRD sugere três)</legend>
        <div className="grid gap-1 sm:grid-cols-3">
          {NICHE_CODES.map((n) => (
            <label key={n} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="segments" value={n} />
              {NICHES[n].label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium">Cidades</span>
        <CityPicker initial={[]} search={searchMunicipalities} />
      </div>
      <div className="grid gap-3 sm:grid-cols-5">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${base}-start`} className="text-sm font-medium">
            Início
          </label>
          <input id={`${base}-start`} type="date" name="startDate" required defaultValue={today} className={inputStyles} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${base}-end`} className="text-sm font-medium">
            Fim
          </label>
          <input id={`${base}-end`} type="date" name="endDate" required className={inputStyles} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${base}-target`} className="text-sm font-medium">
            Meta de empresas
          </label>
          <input id={`${base}-target`} type="number" name="targetCompanies" min={1} defaultValue={PILOT_DEFAULTS.targetCompanies} className={inputStyles} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${base}-precision`} className="text-sm font-medium">
            Precisão mínima (%)
          </label>
          <input
            id={`${base}-precision`}
            type="number"
            name="precisionTarget"
            min={1}
            max={100}
            defaultValue={PILOT_DEFAULTS.precisionTarget * 100}
            className={inputStyles}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${base}-sample`} className="text-sm font-medium">
            Amostra mínima
          </label>
          <input id={`${base}-sample`} type="number" name="sampleTarget" min={1} defaultValue={PILOT_DEFAULTS.sampleTarget} className={inputStyles} />
        </div>
      </div>
      <div>
        <Button type="submit" disabled={pending}>
          Criar piloto
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function AddCostForm({ workspaceId, planId, today }: { workspaceId: string; planId: string; today: string }) {
  const [state, action, pending] = useActionState(addCost.bind(null, workspaceId, planId), IDLE);
  const base = useId();
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[1fr_9rem_6rem_7rem_8rem_auto] sm:items-end">
      <div className="flex flex-col gap-1">
        <label htmlFor={`${base}-d`} className="text-xs text-muted">
          Descrição
        </label>
        <input id={`${base}-d`} name="description" required maxLength={200} className={inputStyles} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${base}-date`} className="text-xs text-muted">
          Data
        </label>
        <input id={`${base}-date`} type="date" name="incurredOn" required defaultValue={today} className={inputStyles} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${base}-h`} className="text-xs text-muted">
          Horas
        </label>
        <input id={`${base}-h`} name="hours" inputMode="decimal" className={inputStyles} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${base}-r`} className="text-xs text-muted">
          R$/hora
        </label>
        <input id={`${base}-r`} name="rate" inputMode="decimal" className={inputStyles} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${base}-a`} className="text-xs text-muted">
          ou valor (R$)
        </label>
        <input id={`${base}-a`} name="amount" inputMode="decimal" className={inputStyles} />
      </div>
      <Button type="submit" variant="secondary" disabled={pending}>
        Lançar
      </Button>
      <div className="sm:col-span-6">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function RemoveCostButton({ workspaceId, planId, costId }: { workspaceId: string; planId: string; costId: string }) {
  const bound = removeCost.bind(null, workspaceId, planId, costId);
  const [state, action, pending] = useActionState((prev: FormStatus) => bound(prev), IDLE);
  return (
    <form action={action}>
      <Button type="submit" variant="danger" disabled={pending} aria-label="Remover custo">
        Remover
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function GateForm({
  workspaceId,
  planId,
  gate,
  status,
  note,
  label,
}: {
  workspaceId: string;
  planId: string;
  gate: string;
  status: string;
  note: string | null;
  label: string;
}) {
  const [state, action, pending] = useActionState(checkGate.bind(null, workspaceId, planId, gate), IDLE);
  const base = useId();
  return (
    <form action={action} className="flex flex-col gap-2" aria-label={`Atualizar ${label}`}>
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${base}-s`} className="text-xs text-muted">
            Situação
          </label>
          <select id={`${base}-s`} name="status" defaultValue={status} className={`${inputStyles} w-36`}>
            <option value="PENDING">Pendente</option>
            <option value="PASS">Aprovado</option>
            <option value="FAIL">Reprovado</option>
          </select>
        </div>
        <div className="flex min-w-48 flex-1 flex-col gap-1">
          <label htmlFor={`${base}-n`} className="text-xs text-muted">
            Evidência (o que foi verificado, onde, por quem)
          </label>
          <input id={`${base}-n`} name="note" required maxLength={1000} defaultValue={note ?? ""} className={inputStyles} />
        </div>
        <Button type="submit" variant="secondary" disabled={pending}>
          Salvar
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function DecisionForm({ workspaceId, planId, allPass }: { workspaceId: string; planId: string; allPass: boolean }) {
  const [state, action, pending] = useActionState(decidePilot.bind(null, workspaceId, planId), IDLE);
  const base = useId();
  return (
    <form action={action} className="flex flex-col gap-3">
      <fieldset className="flex flex-col gap-1">
        <legend className="text-sm font-medium">Decisão</legend>
        {PILOT_DECISIONS.map((d) => (
          <label key={d} className="flex items-center gap-2 text-sm">
            <input type="radio" name="decision" value={d} required disabled={d === "GO" && !allPass} />
            {PILOT_DECISION_LABELS[d]}
            {d === "GO" && !allPass ? <span className="text-muted">(exige todos os gates aprovados)</span> : null}
          </label>
        ))}
      </fieldset>
      <label htmlFor={`${base}-j`} className="text-sm font-medium">
        Justificativa
      </label>
      <textarea id={`${base}-j`} name="justification" required minLength={10} maxLength={2000} rows={3} className={`${inputStyles} py-2`} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="confirm" required />
        Entendo que a decisão encerra o piloto e congela as métricas
      </label>
      <div>
        <Button type="submit" disabled={pending}>
          Registrar decisão
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

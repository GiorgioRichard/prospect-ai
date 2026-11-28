"use client";

import type { CommercialProfile } from "@prospect-ai/contracts";
import { NICHES, NICHE_CODES, SERVICE_CODES, SERVICE_LABELS } from "@prospect-ai/domain";
import { useActionState } from "react";
import { CityPicker } from "@/components/city-picker";
import { Button, FormMessage, IDLE, inputStyles } from "@/components/ui";
import { createProfile, deleteProfile, searchMunicipalities, updateProfile } from "./actions";

function CheckboxGroup({
  legend,
  name,
  options,
  checked,
}: {
  legend: string;
  name: string;
  options: { value: string; label: string }[];
  checked: readonly string[];
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">{legend}</legend>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {options.map((option) => (
          <label key={option.value} className="flex min-h-10 items-center gap-2 text-sm">
            <input
              type="checkbox"
              name={name}
              value={option.value}
              defaultChecked={checked.includes(option.value)}
              className="h-4 w-4"
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const SERVICE_OPTIONS = SERVICE_CODES.map((code) => ({ value: code, label: SERVICE_LABELS[code] }));
const NICHE_OPTIONS = NICHE_CODES.map((code) => ({ value: code, label: NICHES[code].label }));

export function ProfileForm({ workspaceId, profile }: { workspaceId: string; profile?: CommercialProfile }) {
  const action = profile
    ? updateProfile.bind(null, workspaceId, profile.id, profile.version)
    : createProfile.bind(null, workspaceId);
  const [state, formAction, pending] = useActionState(action, IDLE);

  return (
    <form action={formAction} className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <label htmlFor="profile-name" className="text-sm font-medium">
          Nome do perfil
        </label>
        <input
          id="profile-name"
          name="name"
          required
          maxLength={100}
          defaultValue={profile?.name}
          className={inputStyles}
          aria-describedby="profile-name-help"
        />
        <p id="profile-name-help" className="text-sm text-muted">
          Ex.: “Sites para clínicas em Campinas”.
        </p>
      </div>
      <CheckboxGroup legend="Serviços que você oferece" name="services" options={SERVICE_OPTIONS} checked={profile?.services ?? []} />
      <CheckboxGroup legend="Nichos de clientes" name="niches" options={NICHE_OPTIONS} checked={profile?.niches ?? []} />
      <CityPicker initial={profile?.regions ?? []} search={searchMunicipalities} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : profile ? "Salvar alterações" : "Criar perfil"}
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function DeleteProfileForm({ workspaceId, profile }: { workspaceId: string; profile: CommercialProfile }) {
  const [state, action, pending] = useActionState(deleteProfile.bind(null, workspaceId, profile.id), IDLE);
  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (!window.confirm(`Excluir o perfil “${profile.name}”?`)) event.preventDefault();
      }}
      className="flex flex-col gap-2"
    >
      <div>
        <Button type="submit" variant="danger" disabled={pending}>
          Excluir perfil
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

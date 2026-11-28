"use client";

import { JOB_LIMITS } from "@prospect-ai/contracts";
import { useActionState } from "react";
import { Button, FormMessage, IDLE, inputStyles } from "@/components/ui";
import { startSearch } from "./actions";

export function SearchForm({
  workspaceId,
  idempotencyKey,
  profiles,
}: {
  workspaceId: string;
  idempotencyKey: string;
  profiles: { id: string; name: string; summary: string }[];
}) {
  const [state, action, pending] = useActionState(startSearch.bind(null, workspaceId, idempotencyKey), IDLE);

  return (
    <form action={action} className="flex flex-col gap-4">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Perfil comercial</legend>
        {profiles.map((profile, index) => (
          <label key={profile.id} className="flex items-start gap-2 text-sm">
            <input type="radio" name="profileId" value={profile.id} defaultChecked={index === 0} className="mt-1 h-4 w-4" />
            <span>
              <span className="font-medium">{profile.name}</span>
              <span className="block text-muted">{profile.summary}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="flex flex-col gap-2">
        <label htmlFor="search-limit" className="text-sm font-medium">
          Máximo de empresas
        </label>
        <input
          id="search-limit"
          name="limit"
          type="number"
          min={1}
          max={JOB_LIMITS.maxResults}
          defaultValue={JOB_LIMITS.defaultResults}
          required
          className={`${inputStyles} w-40`}
          aria-describedby="search-limit-help"
        />
        <p id="search-limit-help" className="text-sm text-muted">
          Entre 1 e {JOB_LIMITS.maxResults}. A busca usa dados públicos do OpenStreetMap e pode levar alguns minutos.
        </p>
      </div>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Iniciando…" : "Buscar empresas"}
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

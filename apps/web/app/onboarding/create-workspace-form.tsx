"use client";

import { useActionState } from "react";
import { Button, FormMessage, IDLE, inputStyles } from "@/components/ui";
import { createWorkspace } from "./actions";

export function CreateWorkspaceForm() {
  const [state, action, pending] = useActionState(createWorkspace, IDLE);

  return (
    <form action={action} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <label htmlFor="name" className="text-sm font-medium">
          Nome do workspace
        </label>
        <input
          id="name"
          name="name"
          required
          maxLength={100}
          className={inputStyles}
          aria-describedby="name-help"
        />
        <p id="name-help" className="text-sm text-muted">
          Ex.: o nome da sua agência ou do seu estúdio. Você poderá convidar a equipe depois.
        </p>
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Criando…" : "Criar workspace"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

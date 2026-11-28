"use client";

import type { Role } from "@prospect-ai/contracts";
import { useActionState } from "react";
import { Button, FormMessage, IDLE, inputStyles } from "@/components/ui";
import { ROLE_LABELS } from "@/lib/member-permissions";
import { addMember, changeMemberRole, removeMember } from "./actions";

export function AddMemberForm({ workspaceId, roles }: { workspaceId: string; roles: Role[] }) {
  const [state, action, pending] = useActionState(addMember.bind(null, workspaceId), IDLE);

  return (
    <form action={action} className="flex flex-col gap-4">
      <div className="grid gap-4 md:grid-cols-[1fr_200px]">
        <div className="flex flex-col gap-2">
          <label htmlFor="new-member-id" className="text-sm font-medium">
            ID do usuário
          </label>
          <input
            id="new-member-id"
            name="userId"
            required
            className={inputStyles}
            aria-describedby="new-member-help"
            autoComplete="off"
          />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="new-member-role" className="text-sm font-medium">
            Papel
          </label>
          <select id="new-member-role" name="role" className={inputStyles} defaultValue={roles.at(-1)}>
            {roles.map((role) => (
              <option key={role} value={role}>
                {ROLE_LABELS[role]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p id="new-member-help" className="text-sm text-muted">
        A pessoa encontra o próprio ID na Visão geral depois de entrar. Convites por e-mail chegam em um
        próximo épico.
      </p>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Adicionando…" : "Adicionar membro"}
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function MemberRoleForm({
  workspaceId,
  userId,
  currentRole,
  options,
  label,
}: {
  workspaceId: string;
  userId: string;
  currentRole: Role;
  options: Role[];
  label: string;
}) {
  const [state, action, pending] = useActionState(changeMemberRole.bind(null, workspaceId, userId), IDLE);
  const selectId = `role-${userId}`;

  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <label htmlFor={selectId} className="sr-only">
        Novo papel para {label}
      </label>
      <select id={selectId} name="role" className={`${inputStyles} w-44`} defaultValue={currentRole}>
        <option value={currentRole} disabled>
          {ROLE_LABELS[currentRole]} (atual)
        </option>
        {options.map((role) => (
          <option key={role} value={role}>
            {ROLE_LABELS[role]}
          </option>
        ))}
      </select>
      <Button type="submit" variant="secondary" disabled={pending}>
        Alterar
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

export function RemoveMemberForm({
  workspaceId,
  userId,
  isSelf,
  label,
}: {
  workspaceId: string;
  userId: string;
  isSelf: boolean;
  label: string;
}) {
  const [state, action, pending] = useActionState(removeMember.bind(null, workspaceId, userId), IDLE);

  return (
    <form
      action={action}
      onSubmit={(event) => {
        const question = isSelf ? "Sair deste workspace?" : `Remover ${label} do workspace?`;
        if (!window.confirm(question)) event.preventDefault();
      }}
      className="flex flex-wrap items-center gap-2"
    >
      <Button type="submit" variant="danger" disabled={pending}>
        {isSelf ? "Sair do workspace" : "Remover"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

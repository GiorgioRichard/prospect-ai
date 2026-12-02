"use client";

import type { Role } from "@prospect-ai/contracts";
import { useActionState } from "react";
import { Button, FormMessage, IDLE, inputStyles } from "@/components/ui";
import { ROLE_LABELS } from "@/lib/member-permissions";
import {
  addMember,
  changeMemberRole,
  createInvitation,
  removeMember,
  revokeInvitation,
  type InviteState,
} from "./actions";

const INVITE_IDLE: InviteState = { status: "idle" };

export function InviteMemberForm({ workspaceId, roles }: { workspaceId: string; roles: Role[] }) {
  const [state, action, pending] = useActionState(createInvitation.bind(null, workspaceId), INVITE_IDLE);

  return (
    <div className="flex flex-col gap-4">
      <form action={action} className="flex flex-col gap-4" noValidate>
        <div className="grid gap-4 md:grid-cols-[1fr_200px]">
          <div className="flex flex-col gap-2">
            <label htmlFor="invite-email" className="text-sm font-medium">
              E-mail
            </label>
            <input
              id="invite-email"
              name="email"
              type="email"
              autoComplete="off"
              required
              className={inputStyles}
              aria-describedby="invite-help"
            />
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="invite-role" className="text-sm font-medium">
              Papel
            </label>
            <select id="invite-role" name="role" className={inputStyles} defaultValue={roles.at(-2) ?? roles.at(-1)}>
              {roles.map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABELS[role]}
                </option>
              ))}
            </select>
          </div>
        </div>
        <p id="invite-help" className="text-sm text-muted">
          Geramos um link de uso único que vale 7 dias. Envie-o à pessoa pelo canal que preferir; ela cria a senha,
          confirma o e-mail e aceita. Proprietário e Administrador precisam ativar a verificação em duas etapas.
        </p>
        <div>
          <Button type="submit" disabled={pending}>
            {pending ? "Gerando…" : "Gerar convite"}
          </Button>
        </div>
        {state.status === "error" ? (
          <p role="alert" className="text-sm text-danger">
            {state.message}
          </p>
        ) : null}
      </form>
      {state.status === "success" ? (
        <div role="status" className="flex flex-col gap-2 rounded-lg border border-border bg-surface-2 p-3">
          <p className="text-sm">
            {state.message} Convite para <strong className="break-all">{state.email}</strong>.
          </p>
          <label htmlFor="invite-link" className="text-sm font-medium">
            Link do convite
          </label>
          <input
            id="invite-link"
            readOnly
            value={state.link}
            className={`${inputStyles} font-mono`}
            onFocus={(event) => event.currentTarget.select()}
          />
          <div>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                void navigator.clipboard?.writeText(state.link);
              }}
            >
              Copiar link
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function RevokeInvitationForm({
  workspaceId,
  invitationId,
  email,
}: {
  workspaceId: string;
  invitationId: string;
  email: string;
}) {
  const [state, action, pending] = useActionState(revokeInvitation.bind(null, workspaceId, invitationId), IDLE);
  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (!window.confirm(`Revogar o convite de ${email}? O link deixa de funcionar.`)) event.preventDefault();
      }}
      className="flex flex-wrap items-center gap-2"
    >
      <Button type="submit" variant="danger" disabled={pending} aria-label={`Revogar convite de ${email}`}>
        Revogar
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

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
        Alternativa ao convite: a pessoa encontra o próprio ID na Visão geral depois de entrar.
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

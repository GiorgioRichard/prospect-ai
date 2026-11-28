import {
  ROLES,
  canManageMembers,
  decideAddMember,
  decideChangeRole,
  decideRemoveMember,
  type WorkspaceRole,
} from "@prospect-ai/domain";

export const ROLE_LABELS: Readonly<Record<WorkspaceRole, string>> = {
  OWNER: "Proprietário",
  ADMIN: "Administrador",
  MEMBER: "Membro",
  VIEWER: "Leitor",
};

export interface MemberRowActions {
  readonly roleOptions: WorkspaceRole[];
  readonly canRemove: boolean;
}

/** Papéis que o usuário pode atribuir a um novo membro (vazio = sem formulário). */
export function addableRoles(actor: WorkspaceRole): WorkspaceRole[] {
  if (!canManageMembers(actor)) return [];
  return ROLES.filter((role) => decideAddMember(actor, role).allowed);
}

/**
 * Ações visíveis em cada linha. Espelha as regras do domínio; a API continua sendo a autoridade.
 */
export function memberRowActions(input: {
  actor: WorkspaceRole;
  actorId: string;
  memberId: string;
  memberRole: WorkspaceRole;
  ownerCount: number;
}): MemberRowActions {
  const { actor, actorId, memberId, memberRole, ownerCount } = input;
  const isSelf = actorId === memberId;
  const roleOptions = canManageMembers(actor)
    ? ROLES.filter(
        (role) =>
          role !== memberRole &&
          decideChangeRole({ actor, currentRole: memberRole, newRole: role, ownerCount }).allowed,
      )
    : [];
  const canRemove = decideRemoveMember({ actor, isSelf, targetRole: memberRole, ownerCount }).allowed;
  return { roleOptions, canRemove };
}

import { memberSchema, pageSchema } from "@prospect-ai/contracts";
import type { Metadata } from "next";
import { Card } from "@/components/ui";
import { ROLE_LABELS, addableRoles, memberRowActions } from "@/lib/member-permissions";
import { loadWorkspace } from "@/lib/workspace";
import { AddMemberForm, MemberRoleForm, RemoveMemberForm } from "./member-forms";

export const metadata: Metadata = { title: "Membros" };

export default async function MembersPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { workspace, userId, api } = await loadWorkspace(workspaceId);
  const result = await api.get(`/v1/workspaces/${workspace.id}/members?limit=100`, pageSchema(memberSchema));

  if (!result.ok) {
    return (
      <Card>
        <h1 className="text-2xl font-semibold tracking-tight">Membros</h1>
        <p role="alert" className="mt-2 text-danger">
          {result.error.message} (código {result.error.requestId})
        </p>
      </Card>
    );
  }

  const members = result.data.items;
  const ownerCount = members.filter((m) => m.role === "OWNER").length;
  const roles = addableRoles(workspace.role);

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">Membros</h1>

      {roles.length > 0 ? (
        <Card>
          <h2 className="mb-4 text-base font-semibold tracking-tight">Adicionar membro</h2>
          <AddMemberForm workspaceId={workspace.id} roles={roles} />
        </Card>
      ) : null}

      <Card flush>
        <div className="overflow-x-auto" role="region" aria-label="Tabela de membros" tabIndex={0}>
        <table className="w-full min-w-[32rem] text-left text-sm">
          <caption className="sr-only">Membros do workspace {workspace.name}</caption>
          <thead className="border-b border-border text-muted">
            <tr>
              <th scope="col" className="px-6 py-3 font-medium">
                Usuário
              </th>
              <th scope="col" className="px-6 py-3 font-medium">
                Papel
              </th>
              <th scope="col" className="px-6 py-3 font-medium">
                Ações
              </th>
            </tr>
          </thead>
          <tbody>
            {members.map((member) => {
              const isSelf = member.userId === userId;
              const label = isSelf ? "você" : member.userId;
              const actions = memberRowActions({
                actor: workspace.role,
                actorId: userId,
                memberId: member.userId,
                memberRole: member.role,
                ownerCount,
              });
              return (
                <tr key={member.userId} className="border-b border-border last:border-b-0 align-top">
                  <td className="px-6 py-4">
                    <code className="break-all">{member.userId}</code>
                    {isSelf ? <span className="ml-2 text-muted">(você)</span> : null}
                  </td>
                  <td className="px-6 py-4">{ROLE_LABELS[member.role]}</td>
                  <td className="flex flex-col gap-2 px-6 py-4">
                    {actions.roleOptions.length > 0 ? (
                      <MemberRoleForm
                        workspaceId={workspace.id}
                        userId={member.userId}
                        currentRole={member.role}
                        options={actions.roleOptions}
                        label={label}
                      />
                    ) : null}
                    {actions.canRemove ? (
                      <RemoveMemberForm workspaceId={workspace.id} userId={member.userId} isSelf={isSelf} label={label} />
                    ) : null}
                    {actions.roleOptions.length === 0 && !actions.canRemove ? (
                      <span className="text-muted">—</span>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </Card>
    </div>
  );
}

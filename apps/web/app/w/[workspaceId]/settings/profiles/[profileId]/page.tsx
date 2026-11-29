import { NICHES, SERVICE_LABELS, canManageProfiles } from "@prospect-ai/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui";
import { loadProfile } from "@/lib/profiles";
import { loadWorkspace } from "@/lib/workspace";
import { DeleteProfileForm, ProfileForm } from "../profile-form";

export const metadata: Metadata = { title: "Perfil comercial" };

export default async function ProfilePage({
  params,
}: {
  params: Promise<{ workspaceId: string; profileId: string }>;
}) {
  const { workspaceId, profileId } = await params;
  const { workspace, api } = await loadWorkspace(workspaceId);
  const profile = await loadProfile(api, workspace.id, profileId);
  const back = `/w/${workspace.id}/settings/profiles`;
  const canManage = canManageProfiles(workspace.role);

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <Link href={back} className="text-sm text-primary underline">
        ← Perfis comerciais
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{profile.name}</h1>
      {canManage ? (
        <>
          <Card>
            <ProfileForm workspaceId={workspace.id} profile={profile} />
          </Card>
          <Card>
            <h2 className="mb-2 text-lg font-medium">Excluir perfil</h2>
            <p className="mb-4 text-sm text-muted">A exclusão é definitiva.</p>
            <DeleteProfileForm workspaceId={workspace.id} profile={profile} />
          </Card>
        </>
      ) : (
        <Card>
          <dl className="grid gap-x-4 gap-y-3 text-sm sm:grid-cols-[auto_1fr]">
            <dt className="text-muted">Serviços</dt>
            <dd>{profile.services.map((s) => SERVICE_LABELS[s]).join(", ")}</dd>
            <dt className="text-muted">Nichos</dt>
            <dd>{profile.niches.map((n) => NICHES[n].label).join(", ")}</dd>
            <dt className="text-muted">Cidades</dt>
            <dd>{profile.regions.map((r) => `${r.name}/${r.uf}`).join(", ")}</dd>
          </dl>
          <p className="mt-4 text-sm text-muted">Apenas proprietários e administradores editam perfis.</p>
        </Card>
      )}
    </div>
  );
}

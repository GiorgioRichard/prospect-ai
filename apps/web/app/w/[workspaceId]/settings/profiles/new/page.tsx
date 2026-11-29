import { canManageProfiles } from "@prospect-ai/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui";
import { loadWorkspace } from "@/lib/workspace";
import { ProfileForm } from "../profile-form";

export const metadata: Metadata = { title: "Novo perfil comercial" };

export default async function NewProfilePage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { workspace } = await loadWorkspace(workspaceId);
  const back = `/w/${workspace.id}/settings/profiles`;

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <Link href={back} className="text-sm text-primary underline">
        ← Perfis comerciais
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">Novo perfil comercial</h1>
      <Card>
        {canManageProfiles(workspace.role) ? (
          <ProfileForm workspaceId={workspace.id} />
        ) : (
          <p role="alert">Apenas proprietários e administradores criam perfis comerciais.</p>
        )}
      </Card>
    </div>
  );
}

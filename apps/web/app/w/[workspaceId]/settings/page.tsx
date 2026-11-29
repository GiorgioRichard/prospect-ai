import { redirect } from "next/navigation";

/** Configurações abre na primeira aba. */
export default async function SettingsIndex({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  redirect(`/w/${workspaceId}/settings/profiles`);
}

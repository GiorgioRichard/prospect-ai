import type { ReactNode } from "react";
import { TabNav } from "@/components/shell/tab-nav";

/** Configurações agrupadas em abas (região comum; uma área por vez). */
export default async function SettingsLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const base = `/w/${workspaceId}/settings`;
  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <div className="flex flex-col gap-4">
        <p className="text-sm font-medium tracking-wider text-muted uppercase">Configurações</p>
        <TabNav
          label="Seções de configurações"
          tabs={[
            { href: `${base}/profiles`, label: "Perfis comerciais", icon: "profiles" },
            { href: `${base}/members`, label: "Membros", icon: "members" },
            { href: `${base}/suppression`, label: "Supressão", icon: "suppression" },
            { href: `${base}/appearance`, label: "Aparência", icon: "appearance" },
            { href: `${base}/backup`, label: "Backup", icon: "download" },
          ]}
        />
      </div>
      {children}
    </div>
  );
}

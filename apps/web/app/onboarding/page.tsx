import type { Metadata } from "next";
import { Card } from "@/components/ui";
import { requireSession } from "@/lib/session";
import { CreateWorkspaceForm } from "./create-workspace-form";

export const metadata: Metadata = { title: "Criar workspace" };

export default async function OnboardingPage() {
  const { email } = await requireSession();

  return (
    <main id="conteudo" className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 px-4 py-12">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">Crie seu workspace</h1>
        <p className="text-muted">
          {email ? `Conectado como ${email}. ` : ""}O workspace guarda seus leads, pipeline e equipe.
        </p>
      </header>
      <Card>
        <CreateWorkspaceForm />
      </Card>
    </main>
  );
}

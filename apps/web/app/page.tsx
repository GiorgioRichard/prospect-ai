import { pageSchema, workspaceSchema } from "@prospect-ai/contracts";
import { redirect } from "next/navigation";
import { Card } from "@/components/ui";
import { requireSession } from "@/lib/session";

/** Ponto de entrada: leva ao primeiro workspace ou ao onboarding. */
export default async function HomePage() {
  const { api } = await requireSession();
  const result = await api.get("/v1/workspaces?limit=1", pageSchema(workspaceSchema));

  if (result.ok) {
    const first = result.data.items[0];
    redirect(first ? `/w/${first.id}` : "/onboarding");
  }

  return (
    <main id="conteudo" className="mx-auto max-w-md px-4 py-12">
      <Card>
        <h1 className="text-2xl font-semibold tracking-tight">Não foi possível carregar seus workspaces</h1>
        <p role="alert" className="mt-2 text-muted">
          {result.error.message} (código {result.error.requestId})
        </p>
      </Card>
    </main>
  );
}

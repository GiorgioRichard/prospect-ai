import { templateListSchema } from "@prospect-ai/contracts";
import { MESSAGE_CHANNEL_LABELS, canManageMembers } from "@prospect-ai/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui";
import { loadWorkspace } from "@/lib/workspace";
import { TemplateForm } from "../message-forms";

export const metadata: Metadata = { title: "Templates de mensagem" };

export default async function TemplatesPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { workspace, api } = await loadWorkspace(workspaceId);
  const result = await api.get(`/v1/workspaces/${workspace.id}/message-templates`, templateListSchema);
  const manager = canManageMembers(workspace.role);

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <Link href={`/w/${workspace.id}/messages`} className="text-sm text-primary underline">
        ← Mensagens
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">Templates de mensagem</h1>
      <Card>
        <h2 className="text-base font-semibold tracking-tight">Como escrever</h2>
        <ul className="mt-2 list-disc pl-5 text-sm">
          <li>
            Campos: <code>{"{{empresa}}"}</code>, <code>{"{{cidade}}"}</code>, <code>{"{{nicho}}"}</code>, <code>{"{{site}}"}</code> e{" "}
            <code>{"{{pontos_de_atencao}}"}</code> (só problemas de evidências aprovadas e vigentes).
          </li>
          <li>
            Trechos entre <code>[[ ]]</code> somem inteiros se algum campo dentro deles faltar. Ex.:{" "}
            <code>{"[[Vi que no site {{site}}:\n{{pontos_de_atencao}}]]"}</code>
          </li>
          <li>Campo ausente fora de [[ ]] impede preparar a mensagem, para nunca sair texto incompleto.</li>
          <li>Editar cria uma nova versão; mensagens já preparadas mantêm a versão usada.</li>
        </ul>
      </Card>

      {manager ? (
        <Card>
          <h2 className="mb-4 text-base font-semibold tracking-tight">Novo template</h2>
          <TemplateForm workspaceId={workspace.id} />
        </Card>
      ) : null}

      {!result.ok ? (
        <p role="alert" className="text-danger">
          {result.error.message}
        </p>
      ) : result.data.items.length === 0 ? (
        <Card>
          <p className="text-sm text-muted">Nenhum template ainda.</p>
        </Card>
      ) : (
        result.data.items.map((t) => (
          <Card key={t.id}>
            <h2 className="text-base font-semibold tracking-tight">
              {t.name} <span className="text-sm text-muted">· {MESSAGE_CHANNEL_LABELS[t.channel]} · versão {t.version}</span>
            </h2>
            <div className="mt-4">
              {manager ? (
                <TemplateForm key={`${t.id}-${t.version}`} workspaceId={workspace.id} template={t} />
              ) : (
                <pre className="whitespace-pre-wrap rounded-md border border-border bg-bg p-3 font-sans text-sm">{t.body}</pre>
              )}
            </div>
          </Card>
        ))
      )}
    </div>
  );
}

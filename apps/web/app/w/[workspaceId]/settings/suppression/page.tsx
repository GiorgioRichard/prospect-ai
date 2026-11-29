import { pageSchema, suppressionSchema } from "@prospect-ai/contracts";
import { SUPPRESSION_REASON_LABELS, canWrite } from "@prospect-ai/domain";
import type { Metadata } from "next";
import { Card } from "@/components/ui";
import { loadWorkspace } from "@/lib/workspace";
import { AddSuppressionForm } from "../../messages/message-forms";

export const metadata: Metadata = { title: "Supressão de contatos" };

const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
const CHANNEL_LABELS = { EMAIL: "E-mail", PHONE: "Telefone/WhatsApp" } as const;

export default async function SuppressionPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { workspace, api, userId } = await loadWorkspace(workspaceId);
  const result = await api.get(`/v1/workspaces/${workspace.id}/suppressions?limit=100`, pageSchema(suppressionSchema));

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">Supressão de contatos</h1>
        <p className="mt-1 text-sm text-muted">
          Contatos que pediram para não ser contatados. Guardamos só uma impressão digital criptográfica (HMAC) do e-mail ou telefone,
          nunca o contato em si; por isso ele não aparece na lista. Vale para leads de qualquer fonte, inclusive os que chegarem depois.
        </p>
      </div>

      {canWrite(workspace.role) ? (
        <Card>
          <h2 className="mb-4 text-base font-semibold tracking-tight">Suprimir contato</h2>
          <AddSuppressionForm workspaceId={workspace.id} />
        </Card>
      ) : null}

      <Card>
        <h2 className="text-base font-semibold tracking-tight">Registros</h2>
        {!result.ok ? (
          <p role="alert" className="mt-2 text-danger">
            {result.error.message}
          </p>
        ) : result.data.items.length === 0 ? (
          <p className="mt-2 text-sm text-muted">Nenhum contato suprimido.</p>
        ) : (
          <div tabIndex={0} className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[32rem] text-left text-sm">
            <caption className="sr-only">Contatos suprimidos</caption>
            <thead className="text-muted">
              <tr>
                <th scope="col" className="py-2 pr-4 font-medium">Canal</th>
                <th scope="col" className="py-2 pr-4 font-medium">Motivo</th>
                <th scope="col" className="py-2 pr-4 font-medium">Registrado por</th>
                <th scope="col" className="py-2 font-medium">Quando</th>
              </tr>
            </thead>
            <tbody>
              {result.data.items.map((s, i) => (
                <tr key={i} className="border-t border-border">
                  <td className="py-2 pr-4">{CHANNEL_LABELS[s.channel]}</td>
                  <td className="py-2 pr-4">{SUPPRESSION_REASON_LABELS[s.reason]}</td>
                  <td className="py-2 pr-4">{s.createdBy === userId ? "Você" : s.createdBy ? "Outro membro" : "—"}</td>
                  <td className="py-2">{dateTime.format(new Date(s.createdAt))}</td>
                </tr>
              ))}
            </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

import { duplicateCandidateSchema, pageSchema, type Lead } from "@prospect-ai/contracts";
import { NICHES, canWrite } from "@prospect-ai/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui";
import { loadWorkspace } from "@/lib/workspace";
import { DuplicateActions } from "./duplicate-actions";

export const metadata: Metadata = { title: "Possíveis duplicatas" };

const SOURCE_LABELS: Record<string, string> = { OSM: "OpenStreetMap", CSV: "CSV", MANUAL: "Manual" };
const dateFormat = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short" });

function LeadSummary({ lead, title }: { lead: Lead; title: string }) {
  const rows: [string, string][] = [
    ["Nicho", lead.niche ? NICHES[lead.niche].label : "—"],
    ["Cidade", lead.municipality ? `${lead.municipality.name}/${lead.municipality.uf}` : "—"],
    ["Site", lead.domain ?? "—"],
    ["Telefone", lead.phone ?? "—"],
    ["Endereço", [lead.street, lead.houseNumber].filter(Boolean).join(", ") || "—"],
    ["Fontes", [...new Set(lead.sources.map((s) => SOURCE_LABELS[s.provider] ?? s.provider))].join(", ") || "—"],
    ["Criado em", dateFormat.format(new Date(lead.createdAt))],
  ];
  return (
    <section className="flex-1 rounded-md border border-border p-4">
      <h3 className="text-xs font-medium uppercase tracking-wide text-muted">{title}</h3>
      <p className="mt-1 font-medium">{lead.name}</p>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className="break-all">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export default async function DuplicatesPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { workspace, api } = await loadWorkspace(workspaceId);
  const result = await api.get(`/v1/workspaces/${workspace.id}/duplicates?limit=50`, pageSchema(duplicateCandidateSchema));
  const writable = canWrite(workspace.role);

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <Link href={`/w/${workspace.id}/leads`} className="text-sm text-primary underline">
        ← Leads
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">Possíveis duplicatas</h1>
      <p className="text-muted">
        Empresas com o mesmo nome na mesma cidade, sem site, telefone ou CNPJ em comum. Ao juntar, o registro mais antigo
        é mantido, recebe os dados que faltavam e as fontes do outro; o mais recente é removido. A junção não pode ser
        desfeita, mas fica registrada no histórico.
      </p>

      {!result.ok ? (
        <Card>
          <p role="alert" className="text-danger">
            {result.error.message} (código {result.error.requestId})
          </p>
        </Card>
      ) : result.data.items.length === 0 ? (
        <Card>
          <p className="text-muted">Nenhuma possível duplicata para revisar.</p>
        </Card>
      ) : (
        <ul className="flex flex-col gap-4">
          {result.data.items.map((item) => (
            <li key={item.id}>
              <Card>
                <div className="flex flex-col gap-4 md:flex-row">
                  <LeadSummary lead={item.existingLead} title="Mantido (mais antigo)" />
                  <LeadSummary lead={item.lead} title="Será removido ao juntar" />
                </div>
                <div className="mt-4">
                  {writable ? (
                    <DuplicateActions workspaceId={workspace.id} candidateId={item.id} label={item.lead.name} />
                  ) : (
                    <p className="text-sm text-muted">Leitores não podem juntar nem descartar.</p>
                  )}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

import { randomUUID } from "node:crypto";
import { leadDetailSchema } from "@prospect-ai/contracts";
import { NICHES, SIGNAL_CODES, SIGNAL_LABELS, canWrite } from "@prospect-ai/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Card } from "@/components/ui";
import { READING_LABELS, describeEvidence, readingOf } from "@/lib/evidence";
import { loadWorkspace } from "@/lib/workspace";
import { AuditLeadButton } from "../audit-buttons";

export const metadata: Metadata = { title: "Lead" };

const SOURCE_LABELS: Record<string, string> = { OSM: "OpenStreetMap", CSV: "CSV", MANUAL: "Manual" };
const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
const READING_STYLES = { ok: "text-success", issue: "text-danger", unknown: "text-muted" } as const;

export default async function LeadPage({ params }: { params: Promise<{ workspaceId: string; leadId: string }> }) {
  const { workspaceId, leadId } = await params;
  if (!z.uuid().safeParse(leadId).success) notFound();
  const { workspace, api } = await loadWorkspace(workspaceId);
  const result = await api.get(`/v1/workspaces/${workspace.id}/leads/${leadId}`, leadDetailSchema);
  if (!result.ok) {
    if (result.status === 404) notFound();
    throw new Error(`Falha ao carregar lead (requestId ${result.error.requestId})`);
  }
  const lead = result.data;
  const bySignal = new Map(lead.evidences.map((e) => [e.signalCode, e]));
  const address = [lead.street, lead.houseNumber, lead.district].filter(Boolean).join(", ");

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <Link href={`/w/${workspace.id}/leads`} className="text-sm text-primary underline">
        ← Leads
      </Link>
      <h1 className="text-2xl font-bold">{lead.name}</h1>

      <Card>
        <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="text-muted">Nicho</dt>
          <dd>{lead.niche ? NICHES[lead.niche].label : "—"}</dd>
          <dt className="text-muted">Cidade</dt>
          <dd>{lead.municipality ? `${lead.municipality.name}/${lead.municipality.uf}` : "—"}</dd>
          <dt className="text-muted">Site</dt>
          <dd className="break-all">{lead.website ?? "—"}</dd>
          <dt className="text-muted">Telefone</dt>
          <dd>{lead.phone ?? "—"}</dd>
          <dt className="text-muted">E-mail</dt>
          <dd>{lead.email ?? "—"}</dd>
          <dt className="text-muted">Endereço</dt>
          <dd>{address || "—"}</dd>
          <dt className="text-muted">Fontes</dt>
          <dd>
            {lead.sources
              .map((s) => `${SOURCE_LABELS[s.provider] ?? s.provider}${s.license ? ` (${s.license})` : ""}`)
              .join(", ") || "—"}
          </dd>
        </dl>
      </Card>

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-medium">Auditoria do site</h2>
            <p className="mt-1 text-sm text-muted">
              {lead.lastAuditAt ? `Última auditoria: ${dateTime.format(new Date(lead.lastAuditAt))}` : "Ainda não auditado."} Verifica só a
              página inicial e o robots.txt; sinais técnicos não indicam interesse de compra.
            </p>
          </div>
          {lead.website && canWrite(workspace.role) ? (
            <AuditLeadButton workspaceId={workspace.id} leadId={lead.id} idempotencyKey={randomUUID()} />
          ) : null}
        </div>
        {!lead.website ? <p className="mt-4 text-sm">Este lead não tem site cadastrado.</p> : null}
        {lead.evidences.length > 0 ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Evidências mais recentes por sinal</caption>
              <thead className="text-muted">
                <tr>
                  <th scope="col" className="py-2 pr-4 font-medium">Sinal</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Leitura</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Observado</th>
                  <th scope="col" className="py-2 font-medium">Quando / método</th>
                </tr>
              </thead>
              <tbody>
                {SIGNAL_CODES.map((code) => {
                  const ev = bySignal.get(code);
                  if (!ev) return null;
                  const reading = readingOf(ev);
                  return (
                    <tr key={code} className="border-t border-border align-top">
                      <th scope="row" className="py-2 pr-4 font-normal">{SIGNAL_LABELS[code]}</th>
                      <td className={`py-2 pr-4 ${READING_STYLES[reading]}`}>{READING_LABELS[reading]}</td>
                      <td className="py-2 pr-4 break-words">{describeEvidence(ev)}</td>
                      <td className="py-2 text-muted">
                        {dateTime.format(new Date(ev.observedAt))}
                        <br />
                        <span className="text-xs">
                          {ev.methodologyVersion} · {ev.status === "DETECTED" ? "detectado, aguardando revisão" : ev.status.toLowerCase()}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </Card>
    </div>
  );
}

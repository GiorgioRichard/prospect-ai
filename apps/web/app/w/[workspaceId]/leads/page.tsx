import { leadSchema, pageSchema } from "@prospect-ai/contracts";
import { randomUUID } from "node:crypto";
import { NICHES, NICHE_CODES, PIPELINE_STAGES, STAGE_LABELS, canImportData, canWrite, isPipelineStage } from "@prospect-ai/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { Card, buttonStyles, inputStyles } from "@/components/ui";
import { loadWorkspace } from "@/lib/workspace";
import { AuditPendingButton } from "./audit-buttons";

export const metadata: Metadata = { title: "Leads" };

const SOURCE_LABELS: Record<string, string> = { OSM: "OpenStreetMap", CSV: "CSV", MANUAL: "Manual" };

export default async function LeadsPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workspaceId } = await params;
  const sp = await searchParams;
  const { workspace, api } = await loadWorkspace(workspaceId);

  const filters = new URLSearchParams({ limit: "25" });
  const q = typeof sp["q"] === "string" ? sp["q"].trim() : "";
  const niche = typeof sp["niche"] === "string" && (NICHE_CODES as readonly string[]).includes(sp["niche"]) ? sp["niche"] : "";
  const stage = typeof sp["stage"] === "string" && isPipelineStage(sp["stage"]) ? sp["stage"] : "";
  const cursor = typeof sp["cursor"] === "string" ? sp["cursor"] : "";
  if (q.length >= 2) filters.set("q", q);
  if (niche) filters.set("niche", niche);
  if (stage) filters.set("stage", stage);
  if (cursor) filters.set("cursor", cursor);

  const result = await api.get(`/v1/workspaces/${workspace.id}/leads?${filters.toString()}`, pageSchema(leadSchema));
  const base = `/w/${workspace.id}/leads`;
  const nextHref = (next: string) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (niche) params.set("niche", niche);
    if (stage) params.set("stage", stage);
    params.set("cursor", next);
    return `${base}?${params.toString()}`;
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Leads</h1>
        <div className="flex flex-wrap items-start gap-2">
          {canWrite(workspace.role) ? <AuditPendingButton workspaceId={workspace.id} idempotencyKey={randomUUID()} /> : null}
          <Link href={`${base}/duplicates`} className={buttonStyles.secondary}>
            Possíveis duplicatas
          </Link>
          {canImportData(workspace.role) ? (
            <Link href={`${base}/import`} className={buttonStyles.secondary}>
              Importar CSV
            </Link>
          ) : null}
          <Link href={`/w/${workspace.id}/search`} className={buttonStyles.secondary}>
            Buscar empresas
          </Link>
        </div>
      </div>

      <form method="get" action={base} className="flex flex-wrap items-end gap-4" role="search">
        <div className="flex flex-col gap-2">
          <label htmlFor="lead-q" className="text-sm font-medium">
            Nome
          </label>
          <input id="lead-q" name="q" defaultValue={q} minLength={2} className={`${inputStyles} w-64`} />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="lead-niche" className="text-sm font-medium">
            Nicho
          </label>
          <select id="lead-niche" name="niche" defaultValue={niche} className={`${inputStyles} w-56`}>
            <option value="">Todos</option>
            {NICHE_CODES.map((code) => (
              <option key={code} value={code}>
                {NICHES[code].label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="lead-stage" className="text-sm font-medium">
            Etapa
          </label>
          <select id="lead-stage" name="stage" defaultValue={stage} className={`${inputStyles} w-48`}>
            <option value="">Todas</option>
            {PIPELINE_STAGES.map((code) => (
              <option key={code} value={code}>
                {STAGE_LABELS[code]}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className={buttonStyles.secondary}>
          Filtrar
        </button>
      </form>

      {!result.ok ? (
        <Card>
          <p role="alert" className="text-danger">
            {result.error.message} (código {result.error.requestId})
          </p>
        </Card>
      ) : result.data.items.length === 0 ? (
        <Card>
          <p className="text-muted">
            {q || niche || stage ? "Nenhum lead encontrado com esses filtros." : "Nenhum lead ainda. Faça uma busca de empresas."}
          </p>
        </Card>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Leads do workspace</caption>
            <thead className="border-b border-border text-muted">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">Empresa</th>
                <th scope="col" className="px-4 py-3 font-medium">Etapa</th>
                <th scope="col" className="px-4 py-3 font-medium">Nicho</th>
                <th scope="col" className="px-4 py-3 font-medium">Cidade</th>
                <th scope="col" className="px-4 py-3 font-medium">Site</th>
                <th scope="col" className="px-4 py-3 font-medium">Telefone</th>
                <th scope="col" className="px-4 py-3 font-medium">Fonte</th>
              </tr>
            </thead>
            <tbody>
              {result.data.items.map((lead) => (
                <tr key={lead.id} className="border-b border-border last:border-b-0">
                  <td className="px-4 py-3 font-medium">
                    <Link href={`${base}/${lead.id}`} className="underline">
                      {lead.name}
                    </Link>
                  </td>
                  <td className="px-4 py-3">{STAGE_LABELS[lead.stage]}</td>
                  <td className="px-4 py-3">{lead.niche ? NICHES[lead.niche].label : "—"}</td>
                  <td className="px-4 py-3">{lead.municipality ? `${lead.municipality.name}/${lead.municipality.uf}` : "—"}</td>
                  <td className="px-4 py-3">{lead.domain ?? "—"}</td>
                  <td className="px-4 py-3">{lead.phone ?? "—"}</td>
                  <td className="px-4 py-3">
                    {[...new Set(lead.sources.map((s) => SOURCE_LABELS[s.provider] ?? s.provider))].join(", ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {result.ok && result.data.nextCursor ? (
        <Link href={nextHref(result.data.nextCursor)} className="text-primary underline">
          Próxima página
        </Link>
      ) : null}

      <p className="text-xs text-muted">
        Dados de empresas da fonte OpenStreetMap © colaboradores do OpenStreetMap, licença ODbL. Sites e telefones são
        sinais públicos e não indicam interesse de compra.
      </p>
    </div>
  );
}

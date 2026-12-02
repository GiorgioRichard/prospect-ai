import { leadSchema, pageSchema } from "@prospect-ai/contracts";
import { randomUUID } from "node:crypto";
import {
  NICHES,
  NICHE_CODES,
  PIPELINE_STAGES,
  SERVICE_CODES,
  STAGE_LABELS,
  canImportData,
  canWrite,
  isPipelineStage,
} from "@prospect-ai/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/icons/icon";
import { Card, EmptyState, PageHeader, StatusPill, buttonStyles, inputStyles } from "@/components/ui";
import { WorkTypeList } from "@/components/work-type";
import { STAGE_TONES } from "@/lib/pipeline";
import { WORK_TYPE_OPTION_GROUPS } from "@/lib/work-types";
import { loadWorkspace } from "@/lib/workspace";
import { AuditPendingButton } from "./audit-buttons";

export const metadata: Metadata = { title: "Leads" };

const SOURCE_LABELS: Record<string, string> = { OSM: "OpenStreetMap", CSV: "CSV", MANUAL: "Manual" };

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter((w) => w.length > 2)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("") || name.slice(0, 2).toUpperCase()
  );
}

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
  const workType =
    typeof sp["workType"] === "string" && (SERVICE_CODES as readonly string[]).includes(sp["workType"]) ? sp["workType"] : "";
  const cursor = typeof sp["cursor"] === "string" ? sp["cursor"] : "";
  if (q.length >= 2) filters.set("q", q);
  if (niche) filters.set("niche", niche);
  if (stage) filters.set("stage", stage);
  if (workType) filters.set("workType", workType);
  if (cursor) filters.set("cursor", cursor);

  const result = await api.get(`/v1/workspaces/${workspace.id}/leads?${filters.toString()}`, pageSchema(leadSchema));
  const base = `/w/${workspace.id}/leads`;
  const nextHref = (next: string) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (niche) params.set("niche", niche);
    if (stage) params.set("stage", stage);
    if (workType) params.set("workType", workType);
    params.set("cursor", next);
    return `${base}?${params.toString()}`;
  };
  const filtered = Boolean(q || niche || stage || workType);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Leads"
        description="Empresas encontradas, importadas ou cadastradas, com etapa e sinais públicos."
        actions={
          <>
            {canWrite(workspace.role) ? <AuditPendingButton workspaceId={workspace.id} idempotencyKey={randomUUID()} /> : null}
            <Link href={`${base}/duplicates`} className={buttonStyles.secondary}>
              Possíveis duplicatas
            </Link>
            {canImportData(workspace.role) ? (
              <Link href={`${base}/import`} className={buttonStyles.secondary}>
                <Icon name="upload" size={16} /> Importar CSV
              </Link>
            ) : null}
            <Link href={`/w/${workspace.id}/search`} className={buttonStyles.primary}>
              <Icon name="search" size={16} /> Buscar empresas
            </Link>
          </>
        }
      />

      <Card flush>
        <form
          method="get"
          action={base}
          className="flex flex-wrap items-end gap-3 border-b border-border p-4"
          role="search"
          aria-label="Filtrar leads"
        >
          <div className="flex w-full flex-col gap-1.5 sm:w-64">
            <label htmlFor="lead-q" className="text-xs font-medium text-muted">
              Nome
            </label>
            <input id="lead-q" name="q" defaultValue={q} minLength={2} placeholder="Clínica, padaria…" className={inputStyles} />
          </div>
          <div className="flex w-full flex-col gap-1.5 sm:w-52">
            <label htmlFor="lead-niche" className="text-xs font-medium text-muted">
              Nicho
            </label>
            <select id="lead-niche" name="niche" defaultValue={niche} className={inputStyles}>
              <option value="">Todos</option>
              {NICHE_CODES.map((code) => (
                <option key={code} value={code}>
                  {NICHES[code].label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex w-full flex-col gap-1.5 sm:w-44">
            <label htmlFor="lead-stage" className="text-xs font-medium text-muted">
              Etapa
            </label>
            <select id="lead-stage" name="stage" defaultValue={stage} className={inputStyles}>
              <option value="">Todas</option>
              {PIPELINE_STAGES.map((code) => (
                <option key={code} value={code}>
                  {STAGE_LABELS[code]}
                </option>
              ))}
            </select>
          </div>
          <div className="flex w-full flex-col gap-1.5 sm:w-56">
            <label htmlFor="lead-work-type" className="text-xs font-medium text-muted">
              Tipo de trabalho
            </label>
            <select id="lead-work-type" name="workType" defaultValue={workType} className={inputStyles}>
              <option value="">Todos</option>
              {WORK_TYPE_OPTION_GROUPS.map((group) => (
                <optgroup key={group.group} label={group.label}>
                  {group.options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          <button type="submit" className={buttonStyles.secondary}>
            Filtrar
          </button>
          {filtered ? (
            <Link href={base} className={buttonStyles.ghost}>
              Limpar
            </Link>
          ) : null}
        </form>

        {!result.ok ? (
          <p role="alert" className="p-4 text-danger">
            {result.error.message} (código {result.error.requestId})
          </p>
        ) : result.data.items.length === 0 ? (
          <EmptyState
            icon="leads"
            title={filtered ? "Nenhum lead com esses filtros" : "Nenhum lead ainda"}
            action={
              filtered ? undefined : (
                <Link href={`/w/${workspace.id}/search`} className={buttonStyles.secondary}>
                  Buscar empresas
                </Link>
              )
            }
          >
            {filtered ? "Nenhum lead encontrado com esses filtros." : "Nenhum lead ainda. Faça uma busca de empresas."}
          </EmptyState>
        ) : (
          <div className="overflow-x-auto" role="region" aria-label="Tabela de leads" tabIndex={0}>
            <table className="w-full min-w-[56rem] text-left text-sm">
              <caption className="sr-only">Leads do workspace</caption>
              <thead>
                <tr>
                  <th scope="col" className="px-4 py-2.5">Empresa</th>
                  <th scope="col" className="px-4 py-2.5">Etapa</th>
                  <th scope="col" className="px-4 py-2.5">Tipo de trabalho</th>
                  <th scope="col" className="px-4 py-2.5">Nicho</th>
                  <th scope="col" className="px-4 py-2.5">Cidade</th>
                  <th scope="col" className="px-4 py-2.5">Site</th>
                  <th scope="col" className="px-4 py-2.5">Telefone</th>
                  <th scope="col" className="px-4 py-2.5">Fonte</th>
                </tr>
              </thead>
              <tbody>
                {result.data.items.map((lead) => (
                  <tr key={lead.id} className="border-t border-border">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <span
                          aria-hidden
                          className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-xs font-semibold text-muted"
                        >
                          {initials(lead.name)}
                        </span>
                        <Link href={`${base}/${lead.id}`} className="font-medium hover:text-primary hover:underline">
                          {lead.name}
                        </Link>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusPill tone={STAGE_TONES[lead.stage]}>{STAGE_LABELS[lead.stage]}</StatusPill>
                    </td>
                    <td className="px-4 py-3">
                      <WorkTypeList workTypes={lead.workTypes.map((w) => w.workType)} suggested={lead.suggestedWorkTypes} />
                    </td>
                    <td className="px-4 py-3">{lead.niche ? NICHES[lead.niche].label : "—"}</td>
                    <td className="px-4 py-3 text-muted">
                      {lead.municipality ? `${lead.municipality.name}/${lead.municipality.uf}` : "—"}
                    </td>
                    <td className="px-4 py-3 text-muted">{lead.domain ?? "—"}</td>
                    <td className="px-4 py-3 whitespace-nowrap text-muted">{lead.phone ?? "—"}</td>
                    <td className="px-4 py-3 text-muted">
                      {[...new Set(lead.sources.map((s) => SOURCE_LABELS[s.provider] ?? s.provider))].join(", ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {result.ok && result.data.nextCursor ? (
          <div className="flex justify-end border-t border-border p-3">
            <Link href={nextHref(result.data.nextCursor)} className={buttonStyles.secondary}>
              Próxima página <Icon name="arrowRight" size={16} />
            </Link>
          </div>
        ) : null}
      </Card>

      <p className="text-xs text-muted">
        Dados de empresas da fonte OpenStreetMap © colaboradores do OpenStreetMap, licença ODbL. Sites e telefones são
        sinais públicos e não indicam interesse de compra.
      </p>
    </div>
  );
}

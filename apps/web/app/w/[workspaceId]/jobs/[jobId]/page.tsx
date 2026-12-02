import { jobSchema, municipalityListSchema } from "@prospect-ai/contracts";
import { NICHES, canWrite } from "@prospect-ai/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Card } from "@/components/ui";
import { BACKUP_CONFLICT_MODE_LABELS } from "@prospect-ai/domain";
import { formatBackupDate } from "@/lib/backup";
import { JOB_STATUS_LABELS, isActiveJob, percent } from "@/lib/jobs";
import { loadWorkspace } from "@/lib/workspace";
import { AutoRefresh, CancelJobForm } from "./job-live";

export const metadata: Metadata = { title: "Acompanhamento de job" };

export default async function JobPage({ params }: { params: Promise<{ workspaceId: string; jobId: string }> }) {
  const { workspaceId, jobId } = await params;
  if (!z.uuid().safeParse(jobId).success) notFound();
  const { workspace, api } = await loadWorkspace(workspaceId);
  const result = await api.get(`/v1/workspaces/${workspace.id}/jobs/${jobId}`, jobSchema);
  if (!result.ok) {
    if (result.status === 404) notFound();
    throw new Error(`Falha ao carregar job (requestId ${result.error.requestId})`);
  }
  const job = result.data;
  const active = isActiveJob(job.status);
  const base = `/w/${workspace.id}`;

  const isImport = job.type === "CSV_IMPORT";
  const isAudit = job.type === "AUDIT";
  const isRadar = job.type === "RADAR";
  const isDiagnostic = job.type === "DIAGNOSTIC";
  const isBackup = job.type === "BACKUP_RESTORE";

  // Nomes das cidades para a tabela de cobertura (só buscas).
  const cityIds = job.type === "OSM_SEARCH" ? job.payload.municipalityIds.slice(0, 100) : [];
  const lookup = cityIds.length
    ? await api.get(`/v1/municipalities/lookup?ids=${cityIds.join(",")}`, municipalityListSchema)
    : null;
  const names = new Map(lookup?.ok ? lookup.data.items.map((m) => [m.id, `${m.name}/${m.uf}`] as const) : []);
  const cityName = (id: number) => names.get(id) ?? `IBGE ${id}`;
  const unit = isImport ? "linhas válidas" : isBackup ? "leads do arquivo" : isAudit ? "sites" : isRadar ? "leads avaliados" : "combinações de cidade e nicho";
  const progressText =
    job.progress.total > 0 ? `${job.progress.processed} de ${job.progress.total} ${unit}` : "Aguardando";

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <AutoRefresh active={active} />
      <Link
        href={isBackup ? `${base}/settings/backup` : isRadar ? `${base}/radar` : isImport || isAudit ? `${base}/leads` : `${base}/search`}
        className="text-sm text-primary underline"
      >
        {isBackup ? "← Backup" : isRadar ? "← Radar" : isImport || isAudit ? "← Leads" : "← Buscar empresas"}
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">
        {isBackup ? "Restauração de backup" : isImport ? "Importação de CSV" : isAudit ? "Auditoria de sites" : isRadar ? "Radar semanal" : isDiagnostic ? "Diagnóstico em PDF" : "Busca de empresas"}
      </h1>

      <Card>
        <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="text-muted">Situação</dt>
          <dd role="status" aria-live="polite" className="font-medium">
            {JOB_STATUS_LABELS[job.status]}
            {job.cancelRequested && active ? " (cancelamento solicitado)" : ""}
          </dd>
          <dt className="text-muted">Progresso</dt>
          <dd>
            <progress
              max={Math.max(job.progress.total, 1)}
              value={job.progress.processed}
              className="mr-2 align-middle"
              aria-label={isBackup ? "Progresso da restauração" : isImport ? "Progresso da importação" : isAudit ? "Progresso da auditoria" : isRadar ? "Progresso do radar" : "Progresso da busca"}
            />
            {progressText}
          </dd>
          {job.type === "AUDIT" ? (
            <>
              <dt className="text-muted">Leads</dt>
              <dd>
                {job.payload.leadIds.length === 1 ? (
                  <Link href={`${base}/leads/${job.payload.leadIds[0]}`} className="text-primary underline">
                    Ver lead auditado
                  </Link>
                ) : (
                  `${job.payload.leadIds.length} leads`
                )}
              </dd>
            </>
          ) : job.type === "DIAGNOSTIC" ? (
            <>
              <dt className="text-muted">Diagnóstico</dt>
              <dd>
                <Link href={`${base}/diagnostics`} className="text-primary underline">
                  Ver diagnósticos
                </Link>
              </dd>
            </>
          ) : job.type === "RADAR" ? (
            <>
              <dt className="text-muted">Semana</dt>
              <dd>{new Date(`${job.payload.weekStart}T12:00:00Z`).toLocaleDateString("pt-BR", { timeZone: "UTC" })}</dd>
            </>
          ) : job.type === "OSM_SEARCH" ? (
            <>
              <dt className="text-muted">Nichos</dt>
              <dd>{job.payload.niches.map((n) => NICHES[n].label).join(", ")}</dd>
            </>
          ) : job.type === "BACKUP_RESTORE" ? (
            <>
              <dt className="text-muted">Arquivo</dt>
              <dd className="break-all">{job.payload.fileName}</dd>
              <dt className="text-muted">Origem</dt>
              <dd>
                {job.payload.sourceWorkspaceName}, exportado em {formatBackupDate(job.payload.exportedAt)}
              </dd>
              <dt className="text-muted">O que já existia</dt>
              <dd>{BACKUP_CONFLICT_MODE_LABELS[job.payload.conflictMode]}</dd>
              <dt className="text-muted">No arquivo</dt>
              <dd>
                {job.payload.counts.profiles} perfis · {job.payload.counts.jobs} buscas e importações · {job.payload.counts.leads} leads ·{" "}
                {job.payload.counts.events} registros de histórico
              </dd>
            </>
          ) : job.type === "CSV_IMPORT" ? (
            <>
              <dt className="text-muted">Arquivo</dt>
              <dd className="break-all">{job.payload.fileName}</dd>
              <dt className="text-muted">Origem declarada</dt>
              <dd>{job.payload.origin}</dd>
              <dt className="text-muted">Linhas</dt>
              <dd>
                {job.payload.totalRows} no arquivo · {job.payload.validRows} válidas · {job.payload.rejectedRows} rejeitadas
                {job.payload.rejectedRows > 0 ? (
                  <a href={`${base}/jobs/${job.id}/rejected`} className="ml-2 text-primary underline" download>
                    Baixar linhas rejeitadas
                  </a>
                ) : null}
              </dd>
              {job.payload.ignoredColumns.length > 0 ? (
                <>
                  <dt className="text-muted">Colunas ignoradas</dt>
                  <dd>{job.payload.ignoredColumns.join(", ")}</dd>
                </>
              ) : null}
            </>
          ) : null}
          <dt className="text-muted">Tentativas</dt>
          <dd>{job.attempts}</dd>
        </dl>
        {active && canWrite(workspace.role) && !job.cancelRequested ? (
          <div className="mt-4">
            <CancelJobForm workspaceId={workspace.id} jobId={job.id} />
          </div>
        ) : null}
      </Card>

      {job.type === "AUDIT" && job.result ? (
        <Card>
          <h2 className="text-base font-semibold tracking-tight">Resultado</h2>
          <p className="mt-2 text-sm">
            {job.result.audited} sites auditados · {job.result.inconclusive} inconclusivos (não responderam ou bloqueados) ·{" "}
            {job.result.skippedNoWebsite} sem site · {job.result.evidences} evidências registradas
            {job.result.conflicts > 0 ? ` · ${job.result.conflicts} em conflito com evidências verificadas` : ""}
          </p>
          <p className="mt-2 text-sm text-muted">
            As evidências entram como “detectado” e passam por{" "}
            <Link href={`/w/${workspace.id}/evidences`} className="text-primary underline">
              revisão humana
            </Link>{" "}
            antes de uso comercial.
          </p>
        </Card>
      ) : null}

      {job.type === "DIAGNOSTIC" && job.result ? (
        <Card>
          <h2 className="text-base font-semibold tracking-tight">Resultado</h2>
          <p className="mt-2 text-sm">
            Versão {job.result.version} pronta · {job.result.issues} pontos de atenção · {Math.round(job.result.pdfBytes / 1024)} KB
          </p>
        </Card>
      ) : null}

      {job.type === "BACKUP_RESTORE" && job.result ? (
        <Card>
          <h2 className="text-base font-semibold tracking-tight">Resultado</h2>
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            <li>
              Perfis: {job.result.profilesCreated} novos · {job.result.profilesUpdated} atualizados · {job.result.profilesSkipped} mantidos
            </li>
            <li>
              Leads: {job.result.leadsCreated} novos · {job.result.leadsUpdated} atualizados · {job.result.leadsSkipped} mantidos
              {job.result.possibleDuplicates > 0 ? ` · ${job.result.possibleDuplicates} para revisar como possível duplicado` : ""}
            </li>
            <li>
              Buscas e importações: {job.result.jobsRestored} restauradas · {job.result.jobsSkipped} já estavam aqui
            </li>
            <li>
              {job.result.eventsRestored} registros de histórico · {job.result.suppressionsRestored} supressões de contato recriadas
            </li>
          </ul>
          <Link href={`${base}/leads`} className="mt-4 inline-block text-primary underline">
            Ver leads
          </Link>
        </Card>
      ) : null}

      {job.type === "RADAR" && job.result ? (
        <Card>
          <h2 className="text-base font-semibold tracking-tight">Resultado</h2>
          <p className="mt-2 text-sm">
            {job.result.candidates} leads do perfil avaliados · {job.result.items} no radar
          </p>
          <Link href={`${base}/radar?run=${job.result.runId}`} className="mt-4 inline-block text-primary underline">
            Abrir o radar
          </Link>
        </Card>
      ) : null}

      {(job.type === "OSM_SEARCH" || job.type === "CSV_IMPORT") && job.result ? (
        <Card>
          <h2 className="text-base font-semibold tracking-tight">Resultado</h2>
          <p className="mt-2 text-sm">
            {job.result.created} empresas novas · {job.result.updated} atualizadas · {job.result.merged} unidas a leads
            existentes · {job.result.duplicateCandidates}{" "}
            <Link href={`${base}/leads/duplicates`} className="text-primary underline">
              possíveis duplicatas para revisar
            </Link>
          </p>
          {job.result.coverage.length > 0 ? <div tabIndex={0} className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Cobertura de campos por cidade e nicho</caption>
              <thead className="text-muted">
                <tr>
                  <th scope="col" className="py-2 pr-4 font-medium">Cidade</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Nicho</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Encontradas</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Com site</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Com telefone</th>
                  <th scope="col" className="py-2 font-medium">Com endereço</th>
                </tr>
              </thead>
              <tbody>
                {job.result.coverage.map((c) => (
                  <tr key={`${c.municipalityId}/${c.niche}`} className="border-t border-border">
                    <td className="py-2 pr-4">{cityName(c.municipalityId)}</td>
                    <td className="py-2 pr-4">{NICHES[c.niche].label}</td>
                    <td className="py-2 pr-4">{c.found}</td>
                    <td className="py-2 pr-4">{percent(c.withWebsite, c.found)}</td>
                    <td className="py-2 pr-4">{percent(c.withPhone, c.found)}</td>
                    <td className="py-2">{percent(c.withAddress, c.found)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div> : null}
          <Link href={`${base}/leads`} className="mt-4 inline-block text-primary underline">
            Ver leads
          </Link>
        </Card>
      ) : null}

      {job.errors.length > 0 ? (
        <Card>
          <h2 className="text-base font-semibold tracking-tight">Erros</h2>
          <ul className="mt-2 list-disc pl-5 text-sm">
            {job.errors.map((e, i) => (
              <li key={i}>
                <span className="text-muted">{e.scope}:</span> {e.message}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {job.type !== "OSM_SEARCH" ? null : (
        <p className="text-xs text-muted">Dados de empresas © colaboradores do OpenStreetMap (ODbL).</p>
      )}
    </div>
  );
}

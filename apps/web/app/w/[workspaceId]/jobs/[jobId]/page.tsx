import { jobSchema, municipalityListSchema } from "@prospect-ai/contracts";
import { NICHES, canWrite } from "@prospect-ai/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Card } from "@/components/ui";
import { JOB_STATUS_LABELS, isActiveJob, percent } from "@/lib/jobs";
import { loadWorkspace } from "@/lib/workspace";
import { AutoRefresh, CancelJobForm } from "./job-live";

export const metadata: Metadata = { title: "Busca de empresas" };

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

  // Nomes das cidades para a tabela de cobertura.
  const lookup = await api.get(
    `/v1/municipalities/lookup?ids=${job.payload.municipalityIds.slice(0, 100).join(",")}`,
    municipalityListSchema,
  );
  const names = new Map(lookup.ok ? lookup.data.items.map((m) => [m.id, `${m.name}/${m.uf}`] as const) : []);
  const cityName = (id: number) => names.get(id) ?? `IBGE ${id}`;
  const progressText =
    job.progress.total > 0 ? `${job.progress.processed} de ${job.progress.total} combinações de cidade e nicho` : "Aguardando";

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <AutoRefresh active={active} />
      <Link href={`${base}/search`} className="text-sm text-primary underline">
        ← Buscar empresas
      </Link>
      <h1 className="text-2xl font-bold">Busca de empresas</h1>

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
              aria-label="Progresso da busca"
            />
            {progressText}
          </dd>
          <dt className="text-muted">Nichos</dt>
          <dd>{job.payload.niches.map((n) => NICHES[n].label).join(", ")}</dd>
          <dt className="text-muted">Tentativas</dt>
          <dd>{job.attempts}</dd>
        </dl>
        {active && canWrite(workspace.role) && !job.cancelRequested ? (
          <div className="mt-4">
            <CancelJobForm workspaceId={workspace.id} jobId={job.id} />
          </div>
        ) : null}
      </Card>

      {job.result ? (
        <Card>
          <h2 className="text-lg font-medium">Resultado</h2>
          <p className="mt-2 text-sm">
            {job.result.created} empresas novas · {job.result.updated} atualizadas · {job.result.merged} unidas a leads
            existentes · {job.result.duplicateCandidates} possíveis duplicatas para revisar
          </p>
          <div className="mt-4 overflow-x-auto">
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
          </div>
          <Link href={`${base}/leads`} className="mt-4 inline-block text-primary underline">
            Ver leads
          </Link>
        </Card>
      ) : null}

      {job.errors.length > 0 ? (
        <Card>
          <h2 className="text-lg font-medium">Erros</h2>
          <ul className="mt-2 list-disc pl-5 text-sm">
            {job.errors.map((e, i) => (
              <li key={i}>
                <span className="text-muted">{e.scope}:</span> {e.message}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <p className="text-xs text-muted">Dados de empresas © colaboradores do OpenStreetMap (ODbL).</p>
    </div>
  );
}

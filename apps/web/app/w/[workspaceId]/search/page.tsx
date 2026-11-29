import { randomUUID } from "node:crypto";
import { jobSchema, pageSchema } from "@prospect-ai/contracts";
import { NICHES, canWrite } from "@prospect-ai/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { Card, IconChip } from "@/components/ui";
import { JOB_STATUS_LABELS, JOB_TYPE_LABELS, jobSummary } from "@/lib/jobs";
import { listProfiles } from "@/lib/profiles";
import { loadWorkspace } from "@/lib/workspace";
import { SearchForm } from "./search-form";

export const metadata: Metadata = { title: "Buscar empresas" };

const dateFormat = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });

export default async function SearchPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { workspace, api } = await loadWorkspace(workspaceId);
  const [profiles, jobs] = await Promise.all([
    listProfiles(api, workspace.id),
    api.get(`/v1/workspaces/${workspace.id}/jobs?limit=10`, pageSchema(jobSchema)),
  ]);
  const base = `/w/${workspace.id}`;
  const profileItems = profiles.ok ? profiles.data.items : [];

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">Buscar empresas</h1>
      <Card>
        {!canWrite(workspace.role) ? (
          <p>Leitores podem acompanhar as buscas, mas não iniciá-las.</p>
        ) : profileItems.length === 0 ? (
          <p>
            Crie um{" "}
            <Link href={`${base}/settings/profiles/new`} className="text-primary underline">
              perfil comercial
            </Link>{" "}
            para definir cidades e nichos da busca.
          </p>
        ) : (
          <SearchForm
            workspaceId={workspace.id}
            idempotencyKey={randomUUID()}
            profiles={profileItems.map((p) => ({
              id: p.id,
              name: p.name,
              summary: `${p.niches.map((n) => NICHES[n].label).join(", ")} · ${p.regions
                .map((r) => `${r.name}/${r.uf}`)
                .join(", ")}`,
            }))}
          />
        )}
      </Card>

      <Card flush>
        <h2 className="flex items-center gap-2.5 px-5 pt-5 text-base font-semibold tracking-tight">
          <IconChip name="list" size="sm" />
          Buscas, importações e auditorias recentes
        </h2>
        {jobs.ok && jobs.data.items.length > 0 ? (
          <ul className="divide-y divide-border">
            {jobs.data.items.map((job) => (
              <li key={job.id} className="flex flex-wrap items-center justify-between gap-2 px-6 py-3 text-sm">
                <Link href={`${base}/jobs/${job.id}`} className="text-primary underline">
                  {dateFormat.format(new Date(job.createdAt))}
                </Link>
                <span>
                  {JOB_TYPE_LABELS[job.type]} · {JOB_STATUS_LABELS[job.status]}
                </span>
                <span className="text-muted">{jobSummary(job)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 pb-5 pt-2 text-sm text-muted">Nenhuma busca ainda.</p>
        )}
      </Card>
    </div>
  );
}
